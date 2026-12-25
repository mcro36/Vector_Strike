import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattle, scout, resolveTurn, checkOrders, flightTime, parseValue, FIELD, TURN_SECONDS } from './engine.js';

const seeded = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const base = {
    turn: 1, status: 'active', reason: null, ap: 2,
    tank: { x: 40, speed: 8, armor: 3 }, reading: { dt: 2, x: 24 }, scouted: true,
    mortar: { x: 370, hp: 2, ammo: 5 }, threat: null, log: [],
};

const round1 = (n) => Math.round(n * 10) / 10;

// Uses only what the player can see on screen.
function solve(state) {
    const speed = (state.tank.x - state.reading.x) / state.reading.dt;
    for (let aim = FIELD.aimMin; aim <= FIELD.aimMax; aim += FIELD.aimStep) {
        const delay = round1((aim - state.tank.x) / speed - flightTime(state.mortar.x, aim));
        const fire = { aim, delay };
        if (delay >= 0 && !checkOrders(state, { fire })) return fire;
    }
    return null;
}

function play(rng, decide) {
    let state = createBattle(rng);
    while (state.status === 'active') {
        const { state: ready, orders } = decide(state);
        state = resolveTurn(ready, orders, rng).next;
    }
    return state;
}

test('a shot timed by position, speed and flight time hits', () => {
    // 120 m is reached at (120 - 40) / 8 = 10 s, so aim closer: 100 m at 7.5 s.
    const flight = flightTime(370, 100);
    assert.equal(flight, 4.5);
    const { next, timeline } = resolveTurn(base, { fire: { aim: 100, delay: 3 } }, seeded(1));
    assert.equal(timeline.shot.hit, true);
    assert.equal(next.tank.armor, 2);
    assert.equal(next.scouted, false);
    assert.notEqual(next.tank.speed, base.tank.speed);
});

test('ignoring flight time misses, and the log says by how much', () => {
    const { next, timeline } = resolveTurn(base, { fire: { aim: 80, delay: 5 } }, seeded(1));
    assert.equal(timeline.shot.hit, false);
    assert.match(next.log[0].messages[0], /tarde demais. O blindado já estava em 120 m, 40 m à frente/);
});

test('evasion needs distance / time, not just a high speed', () => {
    const state = { ...base, threat: { shelter: 350, shellTime: 4 } };
    const run = (move) => resolveTurn(state, { move }, seeded(1)).next.mortar;
    assert.deepEqual(run({ speed: 5 }), { x: 350, hp: 2, ammo: 5 });
    assert.equal(run({ speed: 9 }).hp, 1);
    assert.equal(run(undefined).hp, 1);
});

test('without fire the tank keeps its pace and the reading stays valid', () => {
    const { next } = resolveTurn(base, {}, seeded(3));
    assert.equal(next.tank.speed, 8);
    assert.equal(next.scouted, true);
    assert.equal((next.tank.x - next.reading.x) / next.reading.dt, 8);
});

test('the tank wins when it reaches the bridge', () => {
    const { next } = resolveTurn({ ...base, tank: { x: 300, speed: 8, armor: 3 } }, {}, seeded(1));
    assert.deepEqual([next.status, next.reason], ['lost', 'bridge']);
});

test('orders over budget or outside the turn are refused', () => {
    const fire = { aim: 100, delay: 3 };
    assert.ok(checkOrders({ ...base, ap: 0 }, { fire }));
    assert.ok(checkOrders(base, { fire: { aim: 100, delay: TURN_SECONDS } }));
    assert.ok(checkOrders(base, { move: { speed: 5 } }));
    assert.equal(checkOrders(base, { fire }), null);
});

test('values accept comma or dot', () => {
    assert.equal(parseValue('4,5'), 4.5);
    assert.equal(parseValue('4.5'), 4.5);
    for (const bad of ['', 'abc', '-1', '1,2,3']) assert.equal(parseValue(bad), null);
});

test('balance: calculating wins, guessing does not', () => {
    const rounds = 2000;
    let calculated = 0;
    let guessed = 0;
    let turns = 0;
    for (let seed = 1; seed <= rounds; seed++) {
        const smart = play(seeded(seed), (state) => {
            const ready = scout(state);
            const fire = solve(ready);
            const orders = { fire };
            if (ready.threat && ready.ap - (fire ? 1 : 0) > 0) {
                orders.move = { speed: round1(Math.abs(ready.threat.shelter - ready.mortar.x) / ready.threat.shellTime) };
            }
            return { state: ready, orders };
        });
        if (smart.status === 'won') calculated++;
        turns += smart.turn;

        const rng = seeded(seed + 1e6);
        const lucky = play(rng, (state) => {
            const aim = Math.min(FIELD.aimMax, Math.ceil((state.tank.x + 10 + rng() * 60) / 10) * 10);
            const delay = round1(rng() * (TURN_SECONDS - flightTime(state.mortar.x, aim)));
            const orders = { fire: { aim, delay } };
            if (state.threat) orders.move = { speed: round1(2 + rng() * 10) };
            return { state, orders };
        });
        if (lucky.status === 'won') guessed++;
    }
    console.log(`calculating ${(100 * calculated) / rounds}% | guessing ${(100 * guessed) / rounds}% | avg turns ${turns / rounds}`);
    assert.ok(calculated / rounds > 0.9);
    assert.ok(guessed / rounds < 0.1);
});
