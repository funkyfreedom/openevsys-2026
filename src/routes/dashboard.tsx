/**
 * The dashboard: the first page after signing in.
 *
 * It shows how many records the user can see, the most recently changed events, the user's own
 * last changes, and a short reminder of how the Events model fits together. Every count uses
 * `visibleClause`, so a viewer's totals never include confidential records they cannot open.
 */

import { newApp } from '../app';
import { listRows, Row, visibleClause } from '../db';
import { Entity } from '../model';
import { Conf, Empty } from '../ui';
import { mustEdit, page } from './common';

export const dashboard = newApp();

dashboard.get('/', async (c) => {
  const u = c.get('user')!;
  const n = async (e: Entity) => {
    const [v, p] = visibleClause(u, e);
    return (
      (
        await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${e} WHERE ${v}`)
          .bind(...p)
          .first<Row>()
      )?.n ?? 0
    );
  };
  const [events, acts, persons, docs] = await Promise.all([
    n('event'),
    n('act'),
    n('person'),
    n('document'),
  ]);
  const recent = await listRows(
    c.env,
    u,
    'event',
    '1=1',
    [],
    'COALESCE(date_updated, created_at) DESC',
    8,
  );
  const mine = (
    await c.env.DB.prepare(
      "SELECT action, entity, record, at FROM audit_log WHERE username = ? AND action IN ('create','update') ORDER BY id DESC LIMIT 8",
    )
      .bind(u.username)
      .all<Row>()
  ).results;
  return page(
    c,
    'Dashboard',
    <>
      <h1>Welcome{u.full_name ? `, ${u.full_name}` : ''}</h1>
      <div class="stats">
        <a class="stat card" href="/events">
          <b>{events}</b>
          <span>events</span>
        </a>
        <a class="stat card" href="/analysis">
          <b>{acts}</b>
          <span>acts</span>
        </a>
        <a class="stat card" href="/persons">
          <b>{persons}</b>
          <span>persons</span>
        </a>
        <a class="stat card" href="/documents">
          <b>{docs}</b>
          <span>documents</span>
        </a>
      </div>
      {mustEdit(c) && (
        <div class="quick">
          <a class="btn primary" href="/events/new">
            Record an event
          </a>
          <a class="btn" href="/persons/new">
            Add a person
          </a>
          <a class="btn" href="/documents/new">
            Upload a document
          </a>
        </div>
      )}
      <div class="grid2">
        <section class="card">
          <h2>Recently changed events</h2>
          {recent.length === 0 ? (
            <Empty>No events yet.</Empty>
          ) : (
            <ul class="plain">
              {recent.map((r) => (
                <li>
                  <a href={`/events/${r.event_record_number}`}>{r.event_title}</a> <Conf row={r} />{' '}
                  <small class="muted">{r.date_updated ?? r.created_at.slice(0, 10)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section class="card">
          <h2>Your last changes</h2>
          {mine.length === 0 ? (
            <Empty>Nothing yet.</Empty>
          ) : (
            <ul class="plain">
              {mine.map((r) => (
                <li>
                  {r.action === 'create' ? 'Created' : 'Updated'} {r.entity}{' '}
                  <small>{r.record}</small> <small class="muted">{r.at}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section class="card how">
        <h2>How the Events model works</h2>
        <p>
          An <b>event</b> is something that happened. Inside it, each <b>act</b> links one{' '}
          <b>victim</b> to what was done to them. <b>Perpetrators</b> join an act through an{' '}
          <b>involvement</b>. <b>Sources</b> say who told you, and <b>interventions</b> record what
          was done in response. Victims, perpetrators, sources and intervening parties are all{' '}
          <b>persons</b>, so one person can play several roles across events.
        </p>
      </section>
    </>,
  );
});
