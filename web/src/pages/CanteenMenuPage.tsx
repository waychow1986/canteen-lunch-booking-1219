import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { addDays, compactDay, hm, md, monthDay, range, weekday } from '../time';
import { Dialog, Spicy } from '../components/Dialog';

type Status = 'unpublished' | 'published' | 'closed' | 'withdrawn';
interface MenuDay {
  date: string;
  weekday: number;
  status: Status;
  deadline: string;
  deadlinePassed: boolean;
  a: { name: string; spicy: boolean } | null;
  b: { name: string; spicy: boolean } | null;
  orderedCounts: { A: number; B: number } | null;
  withdrawnAt: string | null;
  voidedCount: number | null;
}
interface MenuWeek { weekStart: string; weekEnd: string; now: string; published: boolean; days: MenuDay[] }
interface Draft { aName: string; aSpicy: boolean; bName: string; bSpicy: boolean }
interface Change { date: string; package: 'A' | 'B'; oldName: string; newName: string; oldSpicy: boolean; newSpicy: boolean; affectedCount: number }

function draftOf(d: MenuDay): Draft {
  return { aName: d.a?.name ?? '', aSpicy: d.a?.spicy ?? false, bName: d.b?.name ?? '', bSpicy: d.b?.spicy ?? false };
}
const dayText = (date: string) => `${monthDay(date)}（${weekday(date)}）`;

export function CanteenMenuPage() {
  const { me, syncNow, toast } = useSession();
  const [params, setParams] = useSearchParams();
  const start = params.get('week') ?? me!.nextWeekStart;
  const [week, setWeek] = useState<MenuWeek | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [missing, setMissing] = useState<Record<string, 'A' | 'B'>>({});
  const [alert, setAlert] = useState<{ kind: 'error' | 'ok'; text: ReactNode } | null>(null);
  const [withdrawing, setWithdrawing] = useState<{ day: MenuDay; thenSave: boolean } | null>(null);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((w: MenuWeek) => {
    syncNow(w.now);
    setWeek(w);
    setDrafts(Object.fromEntries(w.days.map((d) => [d.date, draftOf(d)])));
    setMissing({});
  }, [syncNow]);

  const load = useCallback(() => {
    api<MenuWeek>('GET', `/api/menus/week?start=${start}`).then(apply).catch((e) => setAlert({ kind: 'error', text: e instanceof ApiError ? e.body.message : '加载失败' }));
  }, [start, apply]);

  useEffect(() => {
    setWeek(null);
    setAlert(null);
    load();
  }, [load]);

  const editable = useMemo(() => (week ? week.days.filter((d) => !d.deadlinePassed) : []), [week]);
  const dirty = week ? editable.some((d) => JSON.stringify(draftOf(d)) !== JSON.stringify({ ...drafts[d.date], aName: drafts[d.date].aName.trim(), bName: drafts[d.date].bName.trim() })) : false;

  function body() {
    return {
      weekStart: start,
      days: editable.map((d) => {
        const x = drafts[d.date];
        return { date: d.date, a: { name: x.aName.trim(), spicy: x.aSpicy }, b: { name: x.bName.trim(), spicy: x.bSpicy } };
      }),
    };
  }

  function rejectedText(dates: string[]) {
    return <><b>{dates.map(dayText).join('、')}已过截止时间 9:30</b>，当天菜单不能再修改或撤销，修改没有保存。</>;
  }

  function handleError(e: unknown) {
    if (e instanceof ApiError && e.body.code === 'MENU_INCOMPLETE') {
      const det = e.body.details as { date: string; missing: 'A' | 'B' }[];
      setMissing(Object.fromEntries(det.map((x) => [x.date, x.missing])));
      setAlert({ kind: 'error', text: det.map((x) => `${dayText(x.date)}只填了 ${x.missing === 'A' ? 'B' : 'A'}，没有填 ${x.missing}。`).join('') + '要开餐须同时填 A、B 的菜名；不开餐请两个都留空。' });
    } else if (e instanceof ApiError && e.body.code === 'DEADLINE_PASSED') {
      setAlert({ kind: 'error', text: e.body.message });
      load();
    } else {
      setAlert({ kind: 'error', text: e instanceof ApiError ? e.body.message : '网络不通，没有保存，请稍后再试。' });
    }
  }

  async function doSave() {
    setBusy(true);
    try {
      const r = await api<{ saved: string[]; rejected: { date: string }[]; week: MenuWeek }>('PUT', '/api/menus/week', body());
      apply(r.week);
      if (r.rejected.length) setAlert({ kind: 'error', text: rejectedText(r.rejected.map((x) => x.date)) });
      else {
        setAlert(null);
        toast(week?.published ? '菜单已保存' : '菜单已保存并放出，员工可以订了');
      }
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
      setChanges(null);
    }
  }

  async function onSave() {
    if (!week) return;
    setAlert(null);
    // 前端先查一遍只填了一个菜名的日子（服务端同样校验）
    const inc: Record<string, 'A' | 'B'> = {};
    for (const d of editable) {
      const x = drafts[d.date];
      if (Boolean(x.aName.trim()) !== Boolean(x.bName.trim())) inc[d.date] = x.aName.trim() ? 'B' : 'A';
    }
    setMissing(inc);
    if (Object.keys(inc).length) {
      handleError(new ApiError(400, { code: 'MENU_INCOMPLETE', message: '', details: Object.entries(inc).map(([date, m]) => ({ date, missing: m })) }));
      return;
    }
    // 已放出的日子两个都清空 = 撤掉，先确认（A-02）
    const cleared = editable.find((d) => d.status === 'published' && !drafts[d.date].aName.trim() && !drafts[d.date].bName.trim());
    if (cleared) {
      setWithdrawing({ day: cleared, thenSave: true });
      return;
    }
    await previewAndSave();
  }

  async function previewAndSave() {
    setBusy(true);
    try {
      const p = await api<{ changes: Change[] }>('POST', '/api/menus/week/preview', body());
      setBusy(false);
      if (p.changes.length) setChanges(p.changes);
      else await doSave();
    } catch (e) {
      setBusy(false);
      handleError(e);
    }
  }

  async function confirmWithdraw() {
    if (!withdrawing) return;
    const { day, thenSave } = withdrawing;
    setBusy(true);
    try {
      await api('POST', `/api/menus/${day.date}/withdraw`, {});
      toast(`已撤掉 ${md(day.date)} 的菜单`);
      setWithdrawing(null);
      setBusy(false);
      // 由“两个菜名都清空”触发的撤掉：其余日子的修改照常保存
      if (thenSave) await previewAndSave();
      else load();
    } catch (e) {
      setWithdrawing(null);
      setBusy(false);
      handleError(e);
    }
  }

  const set = (date: string, patch: Partial<Draft>) => setDrafts({ ...drafts, [date]: { ...drafts[date], ...patch } });
  const isThis = start === me!.thisWeekStart;
  const isNext = start === me!.nextWeekStart;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>菜单管理</h1>
          <p className="small muted">每天两种套餐 A、B。哪天不开餐（如节假日），两个菜名都留空即可，员工那天不能订。</p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => setParams({ week: addDays(start, -7) })}>‹ 上一周</button>
          <b>{range(start, addDays(start, 4)).replace('–', ' – ')}{isThis ? '（本周）' : isNext ? '（下周）' : ''}</b>
          <button type="button" className="btn" onClick={() => setParams({ week: addDays(start, 7) })}>下一周 ›</button>
        </div>
      </div>

      {alert && <div className={`alert ${alert.kind}`} role={alert.kind === 'error' ? 'alert' : 'status'}>{alert.text}</div>}
      {week && !alert && (
        editable.length === 0 ? <div className="alert info">这一周已过截止时间，菜单只能查看。</div>
          : week.published ? <div className="alert info">这一周的菜单已放出，员工可以订。改了菜名或辣标记后，订了该套餐的员工会在订单上看到“菜单有调整”。</div>
            : <div className="alert warn">这一周的菜单还没放出，员工暂时看不到。填好后点“保存并放出”，员工立即可以订。</div>
      )}
      {!week && <div className="center-loading">加载中…</div>}

      {week && (
        <>
          <div className="menu-grid">
            {week.days.map((d) => (
              <DayEditor key={d.date} d={d} draft={drafts[d.date]} missing={missing[d.date]} isToday={d.date === me!.today}
                onChange={(p) => set(d.date, p)} onWithdraw={() => setWithdrawing({ day: d, thenSave: false })} />
            ))}
          </div>
          {editable.length > 0 && (
            <div className="row end" style={{ marginTop: 12 }}>
              {week.published ? (
                <>
                  <button type="button" className="btn" disabled={!dirty || busy} onClick={() => { apply(week); setAlert(null); }}>放弃修改</button>
                  <button type="button" className="btn primary" disabled={busy} onClick={onSave}>保存修改</button>
                </>
              ) : (
                <>
                  <span className="small muted grow">留空的日子不开餐。</span>
                  <button type="button" className="btn primary" disabled={busy} onClick={onSave}>保存并放出</button>
                </>
              )}
            </div>
          )}
          {week.days.some((d) => d.status === 'withdrawn' && !d.deadlinePassed) && (
            <p className="small muted" style={{ marginTop: 8 }}>撤掉的日子在当天 9:30 以前可以重新放菜单；原来作废的订单不恢复，员工需要重新订。</p>
          )}
        </>
      )}

      {withdrawing && (
        <Dialog label="撤掉整天菜单" title={`撤掉 ${dayText(withdrawing.day.date)}的菜单？`} onClose={() => setWithdrawing(null)}>
          {(() => {
            const c = withdrawing.day.orderedCounts ?? { A: 0, B: 0 };
            return <p>这天已有 <b>{c.A + c.B} 人</b>订餐（A {c.A}、B {c.B}）。撤掉后：</p>;
          })()}
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
            <li>这些订单全部作废，不计份数和次数；</li>
            <li>订了的员工在自己的订单上看到“当天不开餐”；</li>
            <li>员工不能再订这天。</li>
          </ul>
          <div className="row end">
            <button type="button" className="btn" onClick={() => setWithdrawing(null)}>取消</button>
            <button type="button" className="btn danger solid" disabled={busy} onClick={confirmWithdraw}>确认撤掉</button>
          </div>
        </Dialog>
      )}

      {changes && (
        <Dialog title="保存菜单修改" onClose={() => setChanges(null)}>
          {changes.map((c) => (
            <div key={c.date + c.package} style={{ marginBottom: 8 }}>
              <p style={{ margin: 0 }}>
                {dayText(c.date)}套餐 {c.package}：“{c.oldName}{c.oldSpicy ? '（辣）' : ''}” → “<b>{c.newName}{c.newSpicy ? '（辣）' : ''}</b>”
              </p>
              <p className="small muted" style={{ margin: 0 }}>
                {c.affectedCount > 0 ? `已订这一套餐的 ${c.affectedCount} 人会在自己的订单上看到“菜单有调整”和新的菜名。` : '目前还没有人订这一套餐。'}
              </p>
            </div>
          ))}
          <div className="row end">
            <button type="button" className="btn" onClick={() => setChanges(null)}>取消</button>
            <button type="button" className="btn primary" disabled={busy} onClick={doSave}>保存</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

const STATUS_TAG: Record<Status, [string, string]> = {
  published: ['tag ok', '已放'],
  unpublished: ['tag off', '未放'],
  closed: ['tag closed', '不开餐'],
  withdrawn: ['tag closed', '已撤掉'],
};

function DayEditor({ d, draft, missing, isToday, onChange, onWithdraw }: {
  d: MenuDay; draft: Draft; missing?: 'A' | 'B'; isToday: boolean; onChange: (p: Partial<Draft>) => void; onWithdraw: () => void;
}) {
  const head = `${md(d.date)} ${isToday ? '今天' : weekday(d.date)}`;
  const label = compactDay(d.date);
  if (d.deadlinePassed) {
    return (
      <section className="menu-day closed" role="group" aria-label={label}>
        <div className="dh"><b>{head}</b><span className="tag locked">🔒 已截止</span></div>
        {d.status === 'published' ? (
          <>
            <div className="ro"><b>A</b> {d.a!.name} {d.a!.spicy && <Spicy short />}</div>
            <div className="ro"><b>B</b> {d.b!.name} {d.b!.spicy && <Spicy short />}</div>
            <div className="meta">已订 A {d.orderedCounts!.A} · B {d.orderedCounts!.B}</div>
            {isToday && <div className="meta">9:30 后当天菜单不能再改或撤销</div>}
          </>
        ) : d.status === 'withdrawn' ? (
          <div className="meta">{d.withdrawnAt && `${md(d.withdrawnAt.slice(0, 10))} ${hm(d.withdrawnAt)} `}已撤掉，当天不开餐</div>
        ) : <div className="meta">没有放菜单，不开餐</div>}
      </section>
    );
  }
  const [cls, text] = STATUS_TAG[d.status];
  const input = (pkg: 'A' | 'B') => {
    const nameKey = pkg === 'A' ? 'aName' : 'bName';
    const spicyKey = pkg === 'A' ? 'aSpicy' : 'bSpicy';
    const placeholder = d.status === 'withdrawn' ? '可重新放菜单' : d.status === 'published' ? '' : d.status === 'closed' ? '不开餐留空' : `套餐 ${pkg} 菜名`;
    return (
      <div className="set">
        <div className="setname">{pkg}</div>
        <input type="text" aria-label={`套餐 ${pkg} 菜名`} value={draft[nameKey]} placeholder={placeholder}
          className={missing === pkg ? 'error' : ''} aria-invalid={missing === pkg}
          onChange={(e) => onChange({ [nameKey]: e.target.value })} />
        {missing === pkg && <div className="field-error">缺少 {pkg} 的菜名</div>}
        <label><input type="checkbox" aria-label={`套餐 ${pkg} 辣`} checked={draft[spicyKey]} onChange={(e) => onChange({ [spicyKey]: e.target.checked })} /> 辣</label>
      </div>
    );
  };
  return (
    <section className={`menu-day${d.status === 'closed' || d.status === 'withdrawn' ? ' closed' : ''}${isToday ? ' today' : ''}`} role="group" aria-label={label}>
      <div className="dh"><b>{head}</b><span className={cls}>{text}</span></div>
      {d.status === 'published' && <div className="meta">已订 A {d.orderedCounts!.A} · B {d.orderedCounts!.B}</div>}
      {d.status === 'closed' && <div className="meta">没有放菜单，员工不能订</div>}
      {d.status === 'withdrawn' && (
        <div className="meta">{d.withdrawnAt && `${md(d.withdrawnAt.slice(0, 10))} ${hm(d.withdrawnAt)} `}撤掉，原有 {d.voidedCount} 份订单已作废，员工看到“当天不开餐”。</div>
      )}
      {input('A')}
      {input('B')}
      {isToday && <div className="meta warn-text">今天 9:30 截止，之后不能再改</div>}
      {d.status === 'published' && <button type="button" className="btn link danger small" onClick={onWithdraw}>撤掉这天菜单</button>}
    </section>
  );
}
