import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, base64ToBlob, download, saveBlob, upload, XLSX_TYPE } from '../api';

interface ImportResult {
  totalRows: number;
  createdCount: number;
  failedCount: number;
  failedRows: { rowNumber: number; loginId: string | null; name: string | null; department: string | null; reason: string }[];
  passwordList: { fileName: string; contentBase64: string } | null;
}

export function AdminImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    if (!file) {
      setError('请先选择名单文件。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setResult(await upload<ImportResult>('/api/imports', file));
    } catch (e) {
      setError(e instanceof ApiError ? `“${file.name}”不能导入：${e.body.message}` : '网络不通，没有导入，请稍后再试。');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setResult(null);
    setFile(null);
    setError(null);
  }

  return (
    <div style={{ maxWidth: 760 }}>
      <h1>导入员工名单</h1>
      <p className="small muted">上传 Excel 批量建员工账号。正确的行直接建好；工号重复或缺字段的行不导入，列在结果里。</p>
      {!result ? (
        <>
          {error && <div className="alert error" role="alert">{error}</div>}
          <div className="card">
            <div className={over ? 'drop over' : 'drop'}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) { setFile(f); setError(null); } }}>
              <div className="big" aria-hidden="true">📄</div>
              <p><b>{file ? `已选择：${file.name}` : '把 Excel 文件拖到这里，或点这里选择文件'}</b></p>
              <p className="small muted">仅支持 .xlsx；第一行为表头：工号、姓名、部门；一次最多 1000 行。</p>
              <input type="file" aria-label="选择名单文件" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} />
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn" onClick={() => download('/api/imports/template', '员工名单模板.xlsx').catch(() => setError('模板下载失败，请稍后再试。'))}>
                <span aria-hidden="true">⬇ </span>下载模板
              </button>
              <span className="grow" />
              <button type="button" className="btn primary" disabled={busy || !file} onClick={start}>{busy ? '正在导入…' : '开始导入'}</button>
            </div>
          </div>
          <div className="card">
            <h3>模板样例</h3>
            <table className="xls" style={{ width: 'auto' }}>
              <thead><tr><th>工号</th><th>姓名</th><th>部门</th></tr></thead>
              <tbody><tr><td>10301</td><td>林佳</td><td>研发二部</td></tr><tr><td>10302</td><td>吴昊</td><td>销售部</td></tr></tbody>
            </table>
            <p className="small muted" style={{ marginTop: 8 }}>导入的账号角色都是“员工”。初始密码由系统为每人生成，导入完成后可下载一份初始密码清单分发。</p>
          </div>
        </>
      ) : (
        <section aria-label="导入结果">
          {result.failedCount === 0 ? (
            <div className="alert ok" role="status">✅ 导入完成：文件共 {result.totalRows} 行，全部建好账号，员工可以用工号登录。</div>
          ) : (
            <div className="stats">
              <div className="stat"><div className="label">文件行数</div><div className="value">{result.totalRows}</div></div>
              <div className="stat"><div className="label">已建账号</div><div className="value" style={{ color: 'var(--ok)' }}>{result.createdCount}</div></div>
              <div className="stat"><div className="label">未导入</div><div className="value" style={{ color: 'var(--danger)' }}>{result.failedCount}</div></div>
            </div>
          )}
          {result.failedCount > 0 && (
            <div className="card flat">
              <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)' }}><b>以下 {result.failedCount} 行没有导入</b> <span className="small muted">（行号为 Excel 里的行号，含表头）</span></div>
              <div className="table-wrap">
                <table aria-label="未导入的行">
                  <thead><tr><th>行号</th><th>工号</th><th>姓名</th><th>部门</th><th>原因</th></tr></thead>
                  <tbody>
                    {result.failedRows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td>{r.rowNumber}</td>
                        {[r.loginId, r.name, r.department].map((v, i) => <td key={i} className={v ? '' : 'muted'}>{v ?? '（空）'}</td>)}
                        <td className="danger-text" style={{ whiteSpace: 'normal' }}>{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {result.passwordList && <p className="small warn-text">初始密码清单只能在这一页下载，离开后不能再下载；需要时可在账号管理里为个人重置密码。</p>}
          <div className="row">
            {result.passwordList && (
              <button type="button" className="btn" onClick={() => saveBlob(base64ToBlob(result.passwordList!.contentBase64, XLSX_TYPE), result.passwordList!.fileName)}>
                <span aria-hidden="true">⬇ </span>下载初始密码清单（{result.createdCount} 人）
              </button>
            )}
            <span className="grow" />
            <Link className="btn" to="/admin/accounts">查看账号</Link>
            <button type="button" className="btn primary" onClick={reset}>再导入一个文件</button>
          </div>
        </section>
      )}
    </div>
  );
}
