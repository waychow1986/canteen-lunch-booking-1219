import { useEffect, useState } from 'react';
import { api, ApiError, download } from '../api';
import { monthLabel, monthDay } from '../time';

interface Summary {
  month: string;
  isCurrentMonth: boolean;
  countedUntil: string;
  countedThrough: string;
  openDays: number;
  accountCount: number;
  fileName: string;
}

export function ExportPage() {
  const [months, setMonths] = useState<{ currentMonth: string; months: string[] } | null>(null);
  const [month, setMonth] = useState<string>('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ currentMonth: string; months: string[] }>('GET', '/api/exports/months')
      .then((m) => {
        setMonths(m);
        // 默认上个月（月底扣餐补）；系统刚开始用、没有上个月时选本月
        setMonth(m.months[1] ?? m.months[0]);
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : '加载失败'));
  }, []);

  useEffect(() => {
    if (!month) return;
    setSummary(null);
    setDone(null);
    api<Summary>('GET', `/api/exports/monthly/summary?month=${month}`)
      .then(setSummary)
      .catch((e) => setError(e instanceof ApiError ? e.body.message : '加载失败'));
  }, [month]);

  async function exportNow() {
    if (!summary) return;
    setBusy(true);
    setError(null);
    try {
      await download(`/api/exports/monthly?month=${summary.month}`, summary.fileName);
      setDone(summary.fileName);
    } catch (e) {
      setError(e instanceof ApiError ? (e.body.param === 'month' ? `月份不对：${e.body.message}` : e.body.message) : '网络不通，没有导出，请稍后再试。');
    } finally {
      setBusy(false);
    }
  }

  const m = summary ? Number(summary.month.slice(5)) : 0;
  return (
    <div style={{ maxWidth: 720 }}>
      <h1>月度订餐次数导出</h1>
      <p className="small muted">每人一行：工号、姓名、部门、当月次数。用于月底扣餐补。</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      {done && <div className="alert ok" role="status">已生成 <b>{done}</b>，浏览器开始下载。</div>}
      <div className="card">
        <label className="field"><span>月份</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)} disabled={!months}>
            {months?.months.map((x) => <option key={x} value={x}>{monthLabel(x)}{x === months.currentMonth ? '（本月）' : ''}</option>)}
          </select>
        </label>
        {summary?.isCurrentMonth && (
          <div className="alert warn">
            {m} 月还没结束。导出的是截至 <b>{monthDay(summary.countedThrough)}</b>已过截止时间的次数，之后的日子不计入；月底请重新导出。
          </div>
        )}
        <div className="rule-box small">
          <b>计数口径</b>
          <ul>
            <li>某天过了 9:30 截止时仍订着 A 或 B，算 1 次；订了没来吃的照算；</li>
            <li>9:30 前取消的、选“不吃”的、没选的、当天不开餐的，不算；</li>
            <li>全部在册员工都列出，没订的记 0；当月订过餐后被停用的员工也列出。</li>
          </ul>
        </div>
        <div className="row">
          <span className="small muted grow">
            {summary ? `${m} 月${summary.isCurrentMonth ? '已截止' : '共'} ${summary.openDays} 个开餐日 · 将导出 ${summary.accountCount} 人` : '正在计算…'}
          </span>
          <button type="button" className="btn primary" disabled={!summary || busy} onClick={exportNow}>
            <span aria-hidden="true">⬇ </span>导出 Excel
          </button>
        </div>
      </div>
      <p className="small muted">文件按部门、再按工号排序，第一行是表头，不含手机号、邮箱。</p>
    </div>
  );
}
