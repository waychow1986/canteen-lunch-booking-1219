import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { addDays, hm, md, monthDay, weekday } from '../time';
import { Spicy } from '../components/Dialog';

interface Counts {
  date: string;
  now: string;
  deadline: string;
  deadlinePassed: boolean;
  menu: 'open' | 'none' | 'withdrawn';
  withdrawnAt: string | null;
  a: { name: string; spicy: boolean; count: number } | null;
  b: { name: string; spicy: boolean; count: number } | null;
  total: number;
  departments: { department: string; A: number; B: number; total: number }[];
  selectableDates: string[];
}

function defaultDate(today: string, thisWeekStart: string): string {
  const offset = (new Date(`${today}T00:00:00Z`).getTime() - new Date(`${thisWeekStart}T00:00:00Z`).getTime()) / 86400000;
  return offset >= 5 ? addDays(thisWeekStart, 7) : today; // 周六、周日默认下周一
}

export function CanteenCountsPage() {
  const { me, syncNow } = useSession();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? defaultDate(me!.today, me!.thisWeekStart);
  const [data, setData] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    api<Counts>('GET', `/api/counts?date=${date}`)
      .then((c) => {
        syncNow(c.now);
        setData(c);
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : '加载失败'));
  }, [date, syncNow]);

  const options = data?.selectableDates ?? [];
  const optLabel = (d: string) => `${monthDay(d)} ${weekday(d)}${d === me!.today ? '（今天）' : ''}`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>份数统计</h1>
          <p className="small muted">按 9:30 截止时仍订着的人数统计；停用账号的未截止订单已自动取消，不计入。</p>
        </div>
        <div className="row">
          <label className="small muted" htmlFor="count-date">日期</label>
          <select id="count-date" style={{ width: 'auto' }} value={date} onChange={(e) => setParams({ date: e.target.value })}>
            {options.length === 0 && <option value={date}>{optLabel(date)}</option>}
            {options.map((d) => <option key={d} value={d}>{optLabel(d)}</option>)}
          </select>
        </div>
      </div>
      {error && <div className="alert error" role="alert">{error}</div>}
      {!data && !error && <div className="center-loading">加载中…</div>}
      {data && data.date === date && (
        data.menu !== 'open' ? (
          <div className="card empty">
            <div className="big" aria-hidden="true">🚫</div>
            <p><b>{monthDay(data.date)}（{weekday(data.date)}）不开餐</b></p>
            <p className="small">
              {data.menu === 'withdrawn' && data.withdrawnAt
                ? `这天的菜单已于 ${md(data.withdrawnAt.slice(0, 10))} ${hm(data.withdrawnAt)} 撤掉，没有份数。`
                : '这天没有放菜单，没有份数。'}
            </p>
          </div>
        ) : (
          <>
            {data.deadlinePassed
              ? <div className="alert ok">🔒 已截止（9:30），份数不再变化，可以按此备菜。</div>
              : <div className="alert warn">⏳ 尚未截止（{data.date === me!.today ? `9:30 截止，现在 ${hm(data.now)}` : `${monthDay(data.date)} 9:30 截止`}），员工还可以改订，数字可能变化。</div>}
            <div className="stats">
              <section className="stat" aria-label="合计"><div className="label">合计</div><div className="value">{data.total}</div><div className="sub">份</div></section>
              <section className="stat" aria-label="套餐 A"><div className="label">A {data.a!.name} {data.a!.spicy && <Spicy short />}</div><div className="value">{data.a!.count}</div><div className="sub">份</div></section>
              <section className="stat" aria-label="套餐 B"><div className="label">B {data.b!.name} {data.b!.spicy && <Spicy short />}</div><div className="value">{data.b!.count}</div><div className="sub">份</div></section>
            </div>
            <div className="card flat">
              <div className="row" style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)' }}><b className="grow">按部门</b><span className="small muted">部门按员工当前所属部门</span></div>
              <div className="table-wrap">
                <table aria-label="按部门">
                  <thead><tr><th>部门</th><th className="num">A</th><th className="num">B</th><th className="num">合计</th></tr></thead>
                  <tbody>
                    {data.departments.map((d) => (
                      <tr key={d.department}><td>{d.department}</td><td className="num">{d.A}</td><td className="num">{d.B}</td><td className="num">{d.total}</td></tr>
                    ))}
                    <tr className="total"><td>合计</td><td className="num">{data.a!.count}</td><td className="num">{data.b!.count}</td><td className="num">{data.total}</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )
      )}
    </>
  );
}
