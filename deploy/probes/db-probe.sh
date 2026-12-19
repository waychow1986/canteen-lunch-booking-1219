#!/usr/bin/env bash
# 依赖 db（PostgreSQL）的探测脚本。
# 只用探测环境提供的工具（bash、python3）；只读本依赖注入的 AIDH_DEP_DB_* 变量。
# 结果写入 $AIDH_PROBE_RESULT：reachable、authenticated、results（本依赖没有声明具名约束，results 为空数组）。
# 证据中不写口令。
set -euo pipefail

: "${AIDH_PROBE_RESULT:?AIDH_PROBE_RESULT 未设置}"

exec timeout 60 python3 -I - <<'PY'
import base64, hashlib, hmac, json, os, socket, ssl, struct

out_path = os.environ["AIDH_PROBE_RESULT"]

def write(reachable, authenticated, note):
    # note 只用于本脚本的标准输出说明（不含口令）；结果文件只写契约规定的三个字段
    print(note)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"reachable": reachable, "authenticated": authenticated, "results": []}, f, ensure_ascii=False)

address = os.environ.get("AIDH_DEP_DB_ADDRESS", "")
database = os.environ.get("AIDH_DEP_DB_DATABASE", "")
user = os.environ.get("AIDH_DEP_DB_USER", "")
password = os.environ.get("AIDH_DEP_DB_PASSWORD", "")
ssl_mode = (os.environ.get("AIDH_DEP_DB_SSL_MODE", "") or "disable").strip()

if ":" not in address:
    write(False, False, "AIDH_DEP_DB_ADDRESS 不是“主机名:端口”格式")
    raise SystemExit(0)
host, port = address.rsplit(":", 1)

def recv_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("连接被对方关闭")
        buf += chunk
    return buf

def read_msg(sock):
    head = recv_exact(sock, 5)
    kind = head[:1]
    length = struct.unpack("!I", head[1:])[0]
    return kind, recv_exact(sock, length - 4)

def send(sock, kind, payload):
    sock.sendall(kind + struct.pack("!I", len(payload) + 4) + payload)

def error_fields(body):
    fields = {}
    for part in body.split(b"\x00"):
        if part:
            fields[part[:1].decode()] = part[1:].decode("utf-8", "replace")
    return fields

try:
    raw = socket.create_connection((host, int(port)), timeout=15)
except Exception as e:  # 连接不上
    write(False, False, "连接失败：" + type(e).__name__)
    raise SystemExit(0)

try:
    sock = raw
    if ssl_mode in ("require", "verify-full"):
        sock.sendall(struct.pack("!II", 8, 80877103))
        answer = recv_exact(sock, 1)
        if answer != b"S":
            write(True, False, "服务器不支持 TLS，但 SSL_MODE=" + ssl_mode)
            raise SystemExit(0)
        ctx = ssl.create_default_context()
        if ssl_mode == "require":
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        sock = ctx.wrap_socket(sock, server_hostname=host)

    params = b"user\x00" + user.encode() + b"\x00database\x00" + database.encode() + b"\x00\x00"
    startup = struct.pack("!I", 196608) + params
    sock.sendall(struct.pack("!I", len(startup) + 4) + startup)

    authenticated = False
    nonce = scram_state = None
    while True:
        kind, body = read_msg(sock)
        if kind == b"E":
            f = error_fields(body)
            code = f.get("C", "")
            # 28P01 口令错误、28000 认证规则拒绝、3D000 数据库不存在
            write(True, False, "服务器拒绝：SQLSTATE " + code)
            raise SystemExit(0)
        if kind == b"R":
            auth = struct.unpack("!I", body[:4])[0]
            if auth == 0:
                authenticated = True
            elif auth == 3:
                send(sock, b"p", password.encode() + b"\x00")
            elif auth == 5:
                salt = body[4:8]
                inner = hashlib.md5(password.encode() + user.encode()).hexdigest().encode()
                send(sock, b"p", b"md5" + hashlib.md5(inner + salt).hexdigest().encode() + b"\x00")
            elif auth == 10:
                mechs = body[4:].split(b"\x00")
                if b"SCRAM-SHA-256" not in mechs:
                    write(True, False, "服务器要求的认证机制不受支持")
                    raise SystemExit(0)
                nonce = base64.b64encode(os.urandom(18)).decode()
                first_bare = "n=,r=" + nonce
                msg = ("n,," + first_bare).encode()
                send(sock, b"p", b"SCRAM-SHA-256\x00" + struct.pack("!I", len(msg)) + msg)
                scram_state = {"first_bare": first_bare}
            elif auth == 11:
                server_first = body[4:].decode()
                attrs = dict(kv.split("=", 1) for kv in server_first.split(","))
                salted = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(attrs["s"]), int(attrs["i"]))
                client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
                stored_key = hashlib.sha256(client_key).digest()
                final_wo_proof = "c=biws,r=" + attrs["r"]
                auth_msg = ",".join([scram_state["first_bare"], server_first, final_wo_proof]).encode()
                sig = hmac.new(stored_key, auth_msg, hashlib.sha256).digest()
                proof = base64.b64encode(bytes(a ^ b for a, b in zip(client_key, sig))).decode()
                send(sock, b"p", (final_wo_proof + ",p=" + proof).encode())
            elif auth == 12:
                pass  # SCRAM 最终消息，随后会收到 AuthenticationOk
            else:
                write(True, False, "服务器要求的认证方式不受支持：" + str(auth))
                raise SystemExit(0)
        if kind == b"Z":
            break

    # 认证通过后确认能执行查询，并记录服务器版本作为证据
    q = b"SHOW server_version\x00"
    send(sock, b"Q", q)
    version = ""
    while True:
        kind, body = read_msg(sock)
        if kind == b"D":
            n = struct.unpack("!H", body[:2])[0]
            if n:
                ln = struct.unpack("!i", body[2:6])[0]
                version = body[6:6 + ln].decode()
        if kind == b"E":
            write(True, True, "已认证，但查询失败：SQLSTATE " + error_fields(body).get("C", ""))
            raise SystemExit(0)
        if kind == b"Z":
            break
    send(sock, b"X", b"")
    write(True, authenticated, "已连接并认证，PostgreSQL 版本 " + version)
except SystemExit:
    raise
except Exception as e:
    write(True, False, "探测中断：" + type(e).__name__)
PY
