/* Shopping lists. A list made from the plan is the plan's needs less what the pantry holds, in
 * whole packs: that arithmetic is core/stock.js, this file only reads and writes rows. */
import { needsFromPlan, shoppingFor } from './core/stock.js';
import { tx } from './db.js';
import { bad, notFound, plain, str, numv, bool, id as idv, date as dateOk, newId, dateRange, b } from './common.js';
import { loadFoods, foodsMap } from './foods.js';
import { loadRecipes } from './recipes.js';
import { loadPantry, addPantry } from './pantry.js';
import { planFrom } from './plan.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** The note shopping.generate gives a row the pantry only vaguely covers ("ok", no amount): itemFrom reports it as maybeHave. */
export const MAYBE_HAVE_NOTE = 'You may already have some';
// An item read with its food's pack size, so "2 x 500 g" can be said without a second call.
const ITEM_SQL = 'SELECT i.*, f.package_size AS package_size FROM shopping_items i LEFT JOIN foods f ON f.id = i.food_id';
const itemFrom = r => ({
  id: r.id, listId: r.list_id, foodId: r.food_id, name: r.name, quantity: r.quantity, unit: r.unit, packs: r.packs,
  packageSize: r.package_size ?? null, category: r.category, retailer: r.retailer, price: r.price, checked: !!r.checked, position: r.position,
  source: r.source, note: r.note, maybeHave: r.source === 'plan' && r.note === MAYBE_HAVE_NOTE
});
const listFrom = r => ({ id: r.id, name: r.name, reusable: !!r.reusable, createdAt: r.created_at, updatedAt: r.updated_at });
const mustList = (db, lid) => {
  const r = db.prepare('SELECT * FROM shopping_lists WHERE id = ?').get(lid);
  if (!r) throw notFound('That shopping list');
  return r;
};
export const getList = (db, lid) => ({
  ...listFrom(mustList(db, lid)),
  items: db.prepare(ITEM_SQL + ' WHERE i.list_id = ? ORDER BY i.position, i.rowid').all(lid).map(itemFrom)
});

export function listLists(db) {
  return db.prepare(`SELECT l.*, (SELECT COUNT(*) FROM shopping_items i WHERE i.list_id = l.id) AS n,
    (SELECT COUNT(*) FROM shopping_items i WHERE i.list_id = l.id AND i.checked = 1) AS done
    FROM shopping_lists l ORDER BY l.updated_at DESC, l.id`).all().map(r => ({ ...listFrom(r), itemCount: r.n, checkedCount: r.done }));
}

export function saveList(db, args, now) {
  const l = plain(args.list, 'list');
  const lid = idv(l.id, 'list.id', { req: false });
  const name = str(l.name, 'list.name', { max: 120, req: !lid });
  if (lid) {
    const cur = mustList(db, lid);
    db.prepare('UPDATE shopping_lists SET name = ?, reusable = ?, updated_at = ? WHERE id = ?')
      .run(name || cur.name, has(l, 'reusable') ? b(bool(l.reusable, 'list.reusable')) : cur.reusable, now, lid);
    return getList(db, lid);
  }
  const nid = newId('l');
  db.prepare('INSERT INTO shopping_lists (id, name, reusable, created_at, updated_at) VALUES (?,?,?,?,?)').run(nid, name, b(bool(l.reusable, 'list.reusable')), now, now);
  return getList(db, nid);
}
export function deleteList(db, args) {
  mustList(db, idv(args.id));
  db.prepare('DELETE FROM shopping_lists WHERE id = ?').run(args.id);
  return { ok: true };
}

export function saveItem(db, args, now) {
  const it = plain(args.item, 'item');
  const iid = idv(it.id, 'item.id', { req: false });
  const curRow = iid ? db.prepare(ITEM_SQL + ' WHERE i.id = ?').get(iid) : null;
  if (iid && !curRow) throw notFound('That shopping item');
  const cur = curRow ? itemFrom(curRow) : null;
  const pick = (k, parse, fallback) => (has(it, k) ? parse(it[k]) : cur ? cur[k] : fallback);
  const listId = cur ? cur.listId : idv(it.listId, 'item.listId');
  mustList(db, listId);
  const foodId = pick('foodId', v => idv(v, 'foodId', { req: false }), null);
  let food = null;
  if (foodId) { food = db.prepare('SELECT name FROM foods WHERE id = ?').get(foodId); if (!food) throw notFound('That food'); }
  const name = pick('name', v => str(v, 'name', { max: 120 }), '') || food?.name || '';
  if (!name) throw bad('name is required');
  const p = {
    name, foodId,
    quantity: pick('quantity', v => numv(v, 'quantity', { max: 1e7 }), null),
    unit: pick('unit', v => str(v, 'unit', { max: 20 }), ''),
    packs: pick('packs', v => numv(v, 'packs', { max: 10000, int: true }), null),
    category: pick('category', v => str(v, 'category', { max: 60 }), ''),
    retailer: pick('retailer', v => str(v, 'retailer', { max: 80 }), ''),
    price: pick('price', v => numv(v, 'price', { max: 1e5 }), null),
    checked: pick('checked', v => bool(v, 'checked'), false),
    note: pick('note', v => str(v, 'note', { max: 300 }), '')
  };
  if (cur) {
    db.prepare(`UPDATE shopping_items SET food_id=?, name=?, quantity=?, unit=?, packs=?, category=?, retailer=?, price=?, checked=?, note=? WHERE id=?`)
      .run(p.foodId, p.name, p.quantity, p.unit, p.packs, p.category, p.retailer, p.price, b(p.checked), p.note, iid);
  } else {
    const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM shopping_items WHERE list_id = ?').get(listId).n;
    const nid = newId('si');
    db.prepare(`INSERT INTO shopping_items (id, list_id, food_id, name, quantity, unit, packs, category, retailer, price, checked, position, source, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'manual',?)`).run(nid, listId, p.foodId, p.name, p.quantity, p.unit, p.packs, p.category, p.retailer, p.price, b(p.checked), pos, p.note);
    return finish(db, nid, listId, now);
  }
  return finish(db, iid, listId, now);
}
function finish(db, iid, listId, now) {
  db.prepare('UPDATE shopping_lists SET updated_at = ? WHERE id = ?').run(now, listId);
  return itemFrom(db.prepare(ITEM_SQL + ' WHERE i.id = ?').get(iid));
}

export function removeItem(db, args, now) {
  const r = db.prepare('SELECT list_id FROM shopping_items WHERE id = ?').get(idv(args.id));
  if (!r) throw notFound('That shopping item');
  db.prepare('DELETE FROM shopping_items WHERE id = ?').run(args.id);
  db.prepare('UPDATE shopping_lists SET updated_at = ? WHERE id = ?').run(now, r.list_id);
  return { ok: true };
}

/** A list from the plan between two dates, less what the pantry holds (core/stock.js). */
export function generateList(db, args, now, today) {
  const from = dateOk(args.from, 'from'), to = dateOk(args.to, 'to');
  dateRange(from, to);
  const name = str(args.name, 'name', { max: 120 }) || `Shopping ${from} to ${to}`;
  const listId = idv(args.listId, 'listId', { req: false });
  if (listId) mustList(db, listId);
  const foodsById = foodsMap(loadFoods(db));
  const recipesById = Object.fromEntries(loadRecipes(db).map(r => [r.id, r]));
  const entries = db.prepare('SELECT * FROM plan WHERE date BETWEEN ? AND ?').all(from, to).map(planFrom);
  const { needs, problems } = needsFromPlan(entries, recipesById, foodsById);
  // Stock that will be gone before the plan starts is no help to it.
  const { items, covered } = shoppingFor(needs, foodsById, loadPantry(db, foodsById), from > today ? from : today);
  const lid = tx(db, () => {
    let target = listId;
    if (target) db.prepare("DELETE FROM shopping_items WHERE list_id = ? AND source = 'plan'").run(target);
    else {
      target = newId('l');
      db.prepare('INSERT INTO shopping_lists (id, name, reusable, created_at, updated_at) VALUES (?,?,0,?,?)').run(target, name, now, now);
    }
    let pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM shopping_items WHERE list_id = ?').get(target).n;
    const add = db.prepare(`INSERT INTO shopping_items (id, list_id, food_id, name, quantity, unit, packs, category, retailer, price, checked, position, source, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,0,?,'plan',?)`);
    for (const i of items) {
      add.run(newId('si'), target, i.foodId, (i.brand ? `${i.name} (${i.brand})` : i.name).slice(0, 120), i.toBuy, i.unit, i.packs, i.category.slice(0, 60), i.retailer.slice(0, 80),
        i.estPrice, pos++, i.maybeHave ? MAYBE_HAVE_NOTE : '');
    }
    db.prepare('UPDATE shopping_lists SET updated_at = ? WHERE id = ?').run(now, target);
    return target;
  });
  return { list: getList(db, lid), covered, problems };
}

export function frequentItems(db) {
  return db.prepare(`SELECT i.food_id AS foodId, f.name AS name, COUNT(*) AS times FROM shopping_items i JOIN foods f ON f.id = i.food_id
    GROUP BY i.food_id ORDER BY times DESC, f.name COLLATE NOCASE LIMIT 20`).all().map(r => ({ foodId: r.foodId, name: r.name, times: r.times }));
}

/** Put bought items into the pantry. Only items linked to a saved food can go. */
export function itemsToPantry(db, args, now) {
  const lid = idv(args.listId, 'listId');
  mustList(db, lid);
  const ids = new Set((Array.isArray(args.itemIds) ? args.itemIds : []).slice(0, 200).map(i => idv(i, 'itemIds[]')));
  if (!ids.size) throw bad('itemIds is empty');
  const rows = db.prepare(ITEM_SQL + ' WHERE i.list_id = ?').all(lid).map(itemFrom).filter(i => ids.has(i.id) && i.foodId);
  if (!rows.length) throw bad('none of those items is linked to a saved food, so they cannot go in the pantry');
  const byId = foodsMap(loadFoods(db));
  const location = args.location;
  return addPantry(db, {
    items: rows.map(i => {
      const food = byId[i.foodId];
      const packs = i.packs && food?.packageSize ? { quantity: i.packs, unit: 'package' } : { quantity: i.quantity, unit: ['g', 'ml'].includes(i.unit) ? i.unit : food?.basis };
      return { foodId: i.foodId, ...packs, ...(location ? { location } : {}), purchased: undefined };
    })
  }, now);
}
