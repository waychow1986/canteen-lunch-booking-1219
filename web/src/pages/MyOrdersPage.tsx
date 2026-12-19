import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { md, monthDay, range, weekday } from '../time';
import type { DayView, OrderWeek } from '../types';
import { Spicy } from '../components/Dialog';

export function MyOrdersPage() {
  const { me, syncNow } = useSession();
  const [weeks, setWeeks] = useState<OrderWeek[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    Promise.all([me.thisWeekStart, me.nextWeekStart].map((s) => api<OrderWeek>('GET', `/api/orders/week?start=${s}`)))
      .then((ws) => {
        syncNow(ws[0].now);
        setWeeks(ws);
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : '加载失败'));
  }, [me, syncNow]);

  return (
    <>
      <h1 style={{ marginBottom: 12 }}>我的订餐</h1>
      {error && <div className="alert error" role="alert">{error}</div>}
      {!weeks && !error && <div className="center-loading">加载中…</div>}
      {weeks?.map((w, i) => {
        const word = i === 0 ? '本周' : '下周';
        const canEdit = w.days.some((d) => d.menu === 'open' && !d.deadlinePassed);
        return (
          <section key={w.weekStart} className="card flat" aria-label={word}>
            <div className="week-title">
              <h2>{word} {range(w.weekStart, w.weekEnd)}</h2>
              {canEdit && <Link className="small" to={i === 0 ? '/order' : `/order?week=${w.weekStart}`}>去改订 ›</Link>}
            </div>
            {!w.menuReleased ? (
              <p className="small muted" style={{ padding: '12px 14px', margin: 0 }}>{word}菜单还没放出。</p>
            ) : (
              <ul className="olist">{w.days.map((d) => <Row key={d.date} d={d} />)}</ul>
            )}
          </section>
        );
      })}
      {weeks && <p className="small muted">只显示本周和下周。</p>}
    </>
  );
}

function Row({ d }: { d: DayView }) {
  const dish = d.myChoice === 'A' ? d.a : d.myChoice === 'B' ? d.b : null;
  let content;
  if (d.menu === 'none') content = <span className="tag closed">不开餐</span>;
  else if (d.menu === 'withdrawn') {
    content = (
      <>
        <span className="tag closed">当天不开餐</span><br />
        <span className="small muted">{d.voidedChoice ? `食堂撤掉了这天的菜单，原订的 ${d.voidedChoice} 已作废` : '食堂撤掉了这天的菜单'}</span>
      </>
    );
  } else if (dish) {
    content = (
      <>
        <span className={d.myChoice === 'A' ? 'badge a' : 'badge b'} aria-hidden="true">{d.myChoice}</span>
        <span className="sr-only">套餐 {d.myChoice} </span>{dish.name} {dish.spicy && <Spicy short />}
        {d.adjusted && (<><br /><span className="tag changed">菜单有调整</span> <span className="small muted">原为“{d.adjusted.originalName}”</span></>)}
      </>
    );
  } else if (d.myChoice === 'NONE') content = <span className="muted">不吃</span>;
  else content = <span className="warn-text">还没选 <span className="small muted">（不选按不吃处理）</span></span>;

  let status = null;
  if (d.menu !== 'withdrawn' && d.deadlinePassed) status = <span className="tag locked">已截止</span>;
  else if (d.menu === 'open' && d.isToday) status = <span className="tag" style={{ background: 'var(--warn-weak)', color: 'var(--warn)' }}>9:30 截止</span>;

  return (
    <li className={d.isToday ? 'is-today' : ''}>
      <div className="d">{d.isToday ? '今天' : `${monthDay(d.date).replace(/ /g, '')}`} <small>{d.isToday ? `${md(d.date)} ${weekday(d.date)}` : weekday(d.date)}</small></div>
      <div className="c">{content}</div>
      <div className="s">{status}</div>
    </li>
  );
}
