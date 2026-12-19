import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, type Choice } from '../api';
import { useSession, useTick } from '../session';
import { compactDay, md, monthDay, range, remaining, weekday } from '../time';
import type { DayView, OrderWeek, SaveResult, WeekRef } from '../types';
import { Spicy } from '../components/Dialog';

function weekLabel(w: WeekRef): string {
  const r = range(w.weekStart, w.weekEnd);
  return w.kind === 'this' ? `本周 ${r}` : w.kind === 'next' ? `下周 ${r}` : r;
}

function weekWord(kind: WeekRef['kind'] | undefined): string {
  return kind === 'this' ? '本周' : kind === 'next' ? '下周' : '这一周';
}

export function OrderPage() {
  const { syncNow, nowMs } = useSession();
  useTick(30000);
  const [params, setParams] = useSearchParams();
  const [weeks, setWeeks] = useState<WeekRef[] | null>(null);
  const [week, setWeek] = useState<OrderWeek | null>(null);
  const [sel, setSel] = useState<Record<string, Choice | null>>({});
  const [result, setResult] = useState<{ ok?: string; errors: string[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const current = params.get('week') ?? weeks?.[0]?.weekStart ?? null;
  const ref = weeks?.find((w) => w.weekStart === current);

  useEffect(() => {
    api<{ weeks: WeekRef[] }>('GET', '/api/orders/weeks').then((r) => setWeeks(r.weeks)).catch((e) => setLoadError(e instanceof ApiError ? e.body.message : '加载失败'));
  }, []);

  const applyWeek = useCallback((w: OrderWeek) => {
    syncNow(w.now);
    setWeek(w);
    setSel(Object.fromEntries(w.days.map((d) => [d.date, d.myChoice])));
  }, [syncNow]);

  useEffect(() => {
    if (!current) return;
    setWeek(null);
    setResult(null);
    api<OrderWeek>('GET', `/api/orders/week?start=${current}`).then(applyWeek).catch((e) => setLoadError(e instanceof ApiError ? e.body.message : '加载失败'));
  }, [current, applyWeek]);

  const now = nowMs();
  const editable = useMemo(
    () => (week ? week.days.filter((d) => d.menu === 'open' && !d.deadlinePassed) : []),
    [week],
  );
  const today = week?.days.find((d) => d.isToday && d.menu === 'open' && !d.deadlinePassed);
  const todayLeft = today ? new Date(today.deadline).getTime() - now : 0;

  async function save() {
    if (!week) return;
    setBusy(true);
    setResult(null);
    try {
      const choices = editable.filter((d) => sel[d.date]).map((d) => ({ date: d.date, choice: sel[d.date] as Choice }));
      const r = await api<SaveResult>('PUT', '/api/orders/week', { weekStart: week.weekStart, choices });
      applyWeek(r.week);
      const errors = r.rejected.map((x) => {
        const day = `${monthDay(x.date)}（${weekday(x.date)}）`;
        if (x.reason === 'NO_MENU') return `${day}不开餐，这天没有保存。`;
        const was = x.currentChoice === 'A' || x.currentChoice === 'B' ? `${x.currentChoice} ${x.currentDishName ?? ''}` : x.currentChoice === 'NONE' ? '不吃' : '还没选';
        return `${day}已过截止时间 9:30，这天的修改没有保存，仍为 ${was}。`;
      });
      const s = r.summary;
      const parts = [`A ${s.A} 天`, `B ${s.B} 天`, `不吃 ${s.NONE} 天`].join('、');
      const uns = s.unselected.length ? `；${s.unselected.map(md).join('、')} 还没选（不选按不吃处理）` : '';
      const ok = r.saved.length || !errors.length
        ? `已保存${weekWord(ref?.kind)}的选择：${parts}${uns}。每天 9:30 前都可以再改。`
        : undefined;
      setResult({ ok, errors: errors.length && r.saved.length ? [...errors, '同一次提交里其他未截止日子的修改照常保存。'] : errors });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setResult({ errors: [e instanceof ApiError ? e.body.message : '网络不通，没有保存，请稍后再试。'] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <h1 className="grow">订餐</h1>
        <span className="small muted">每天 9:30 截止</span>
      </div>
      {loadError && <div className="alert error" role="alert">{loadError}</div>}
      {weeks && (
        <div className="row" style={{ marginBottom: 12 }}>
          {weeks.map((w) => (
            <button key={w.weekStart} type="button" aria-pressed={w.weekStart === current}
              className={w.weekStart === current ? 'btn primary grow' : 'btn grow'}
              onClick={() => setParams(w.weekStart === weeks[0].weekStart ? {} : { week: w.weekStart })}>
              {weekLabel(w)}
            </button>
          ))}
        </div>
      )}
      {weeks && weeks.length <= 2 && (
        <p className="small muted" style={{ margin: '-4px 0 12px' }}>食堂放出更后面一周的菜单后，这里会多出那一周，同样可以订。</p>
      )}
      {!week && !loadError && <div className="center-loading">加载中…</div>}
      {week && (
        <>
          {result?.errors.length ? <div className="alert error" role="alert">{result.errors.map((e, i) => <div key={i}>{i === 0 ? <b>{e}</b> : e}</div>)}</div> : null}
          {result?.ok && <div className="alert ok" role="status">{result.ok}</div>}
          {today && todayLeft > 0 && <div className="alert info">今天的订餐 9:30 截止，还剩 {remaining(todayLeft)}。</div>}
          {!week.menuReleased ? (
            <div className="card empty">
              <div className="big" aria-hidden="true">🗓️</div>
              <p><b>{weekWord(ref?.kind)}菜单还没放出</b></p>
              <p className="small">食堂一般在周五下午放下周菜单，放出后就能在这里订。</p>
            </div>
          ) : (
            <>
              {editable.length > 0 && !result && <p className="small muted">每天选 A、B 或不吃，选好后点底部“保存”。没选的日子按不吃处理。</p>}
              {week.days.map((d) => <DayCard key={d.date} d={d} value={sel[d.date] ?? null} onChange={(c) => setSel({ ...sel, [d.date]: c })} />)}
              {editable.length > 0 ? (
                <div className="sticky-submit">
                  <button type="button" className="btn primary block" disabled={busy} onClick={save}>
                    {busy ? '正在保存…' : `保存${weekWord(ref?.kind)}选择`}
                  </button>
                </div>
              ) : (
                <p className="small muted" style={{ textAlign: 'center' }}>{weekWord(ref?.kind)}已没有可改的日子。</p>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

function DayCard({ d, value, onChange }: { d: DayView; value: Choice | null; onChange: (c: Choice) => void }) {
  const title = `${monthDay(d.date)} ${weekday(d.date)}${d.isToday ? ' · 今天' : ''}`;
  const label = compactDay(d.date);
  if (d.menu === 'none') {
    return (
      <section className="day closed" role="group" aria-label={label}>
        <div className="day-head"><span className="date">{title}</span><span className="tag closed">不开餐</span></div>
        <p className="small muted" style={{ margin: 0 }}>食堂没有放这天的菜单，不能订。</p>
      </section>
    );
  }
  if (d.menu === 'withdrawn') {
    return (
      <section className="day closed" role="group" aria-label={label}>
        <div className="day-head"><span className="date">{title}</span><span className="tag closed">当天不开餐</span></div>
        <p className="small danger-text" style={{ margin: 0 }}>
          {d.voidedChoice ? `食堂已撤掉这天的菜单，你原来订的 ${d.voidedChoice} 已作废，不计次数。` : '食堂已撤掉这天的菜单，这天不能订。'}
        </p>
      </section>
    );
  }
  const adjustedNote = d.adjusted && (
    <>
      你订的 {d.adjusted.package} 由“{d.adjusted.originalName}{d.adjusted.originalSpicy ? '（辣）' : ''}”换成了“{(d.adjusted.package === 'A' ? d.a : d.b)?.name}{(d.adjusted.package === 'A' ? d.a : d.b)?.spicy ? '（辣）' : ''}”。
    </>
  );
  if (d.deadlinePassed) {
    const dish = d.myChoice === 'A' ? d.a : d.myChoice === 'B' ? d.b : null;
    return (
      <section className="day locked" role="group" aria-label={label}>
        <div className="day-head"><span className="date">{title}</span><span className="tag locked">🔒 已截止</span></div>
        {dish ? (
          <p style={{ margin: '0 0 4px' }}><b>{d.myChoice}</b> {dish.name} {dish.spicy && <Spicy />} {d.adjusted && <span className="tag changed">菜单有调整</span>}</p>
        ) : (
          <p style={{ margin: 0 }} className="muted">{d.myChoice === 'NONE' ? '不吃' : '没有选（按不吃处理）'}</p>
        )}
        {d.adjusted && <p className="small muted" style={{ margin: 0 }}>原为“{d.adjusted.originalName}”。</p>}
        {d.isToday && <p className="small muted" style={{ margin: 0 }}>已过 9:30，今天不能再改。</p>}
      </section>
    );
  }
  const name = `day-${d.date}`;
  const opt = (c: Choice, content: ReactNode, aria: string, cls = 'opt') => (
    <label className={cls}>
      <input type="radio" name={name} checked={value === c} onChange={() => onChange(c)} aria-label={aria} />
      <span className="name">{content}</span>
    </label>
  );
  return (
    <section className={d.isToday ? 'day today' : 'day'} role="group" aria-label={label}>
      <div className="day-head">
        <span className="date">{title}</span>
        {d.isToday ? <span className="small warn-text">今天 9:30 截止</span> : <span className="small muted">截止 {md(d.date)} 9:30</span>}
      </div>
      {d.adjusted && (
        <div className="alert warn adj"><span className="tag changed">菜单有调整</span> {adjustedNote}</div>
      )}
      <div className="opts">
        {opt('A', <><span className="code">A</span>{d.a!.name} {d.a!.spicy && <Spicy />}</>, `套餐 A ${d.a!.name}${d.a!.spicy ? ' 辣' : ''}`)}
        {opt('B', <><span className="code">B</span>{d.b!.name} {d.b!.spicy && <Spicy />}</>, `套餐 B ${d.b!.name}${d.b!.spicy ? ' 辣' : ''}`)}
        {opt('NONE', d.isToday && (d.myChoice === 'A' || d.myChoice === 'B') ? '不吃（取消今天的订餐）' : '不吃', '不吃', 'opt none')}
      </div>
      {value === null && <p className="small warn-text" style={{ margin: '6px 0 0' }}>还没选（不选按不吃处理）</p>}
      {d.isToday && (d.myChoice === 'A' || d.myChoice === 'B') && <p className="small muted" style={{ margin: '6px 0 0' }}>取消订餐就是改成“不吃”。</p>}
    </section>
  );
}
