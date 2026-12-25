// Rules of the bridge battle. Pure functions: no React, no database.
// Units are metres and seconds.

export const FIELD = { length: 400, bridge: 320, aimMin: 0, aimMax: 310, aimStep: 10 };
export const TURN_SECONDS = 10;
export const ACTION_POINTS = 2;
export const HIT_RADIUS = 3;
export const MAX_SPEED = 20;

const MORTAR_MIN = 345;
const MORTAR_MAX = 395;
const SHELL_SPEED = 60;

const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
const pick = (rng, list) => list[randInt(rng, 0, list.length - 1)];

export const fmt = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

// Accepts comma or dot. Returns null when the text is not a plain number.
export const parseValue = (text) => {
    const clean = String(text).trim().replace(',', '.');
    return /^\d+(\.\d*)?$|^\.\d+$/.test(clean) ? Number(clean) : null;
};

export const flightTime = (mortarX, aim) =>
    Math.max(2, Math.round((Math.abs(mortarX - aim) / SHELL_SPEED) * 2) / 2);

const newThreat = (rng, mortarX) => {
    const spots = [];
    for (let x = MORTAR_MIN; x <= MORTAR_MAX; x++) {
        const distance = Math.abs(x - mortarX);
        if (distance >= 15 && distance <= 40) spots.push(x);
    }
    return { shelter: pick(rng, spots), shellTime: randInt(rng, 3, 6) };
};

// The tank keeps moving between turns; the drone films that stretch.
const approach = (rng, x, speed) => {
    let dt = randInt(rng, 2, 4);
    while (dt > 1 && x + speed * dt >= FIELD.aimMax) dt--;
    return { x: x + speed * dt, reading: { dt, x } };
};

export function createBattle(rng = Math.random) {
    const speed = randInt(rng, 5, 8);
    const { x, reading } = approach(rng, randInt(rng, 5, 25), speed);
    return {
        turn: 1,
        status: 'active', // active | won | lost
        reason: null, // bridge | mortar | ammo
        ap: ACTION_POINTS,
        tank: { x, speed, armor: 3 },
        reading,
        scouted: false,
        mortar: { x: 370, hp: 2, ammo: 5 },
        threat: null,
        log: [],
    };
}

export function scout(state) {
    if (state.scouted || state.ap < 1) return state;
    return { ...state, scouted: true, ap: state.ap - 1 };
}

// Returns a message when the orders cannot be carried out, otherwise null.
export function checkOrders(state, { fire, move }) {
    const cost = (fire ? 1 : 0) + (move ? 1 : 0);
    if (cost > state.ap) return 'Ordens demais: faltam pontos de ação.';
    if (fire) {
        if (state.mortar.ammo < 1) return 'Sem munição.';
        if (fire.delay === null || fire.delay < 0) return 'Tempo de disparo inválido.';
        const flight = flightTime(state.mortar.x, fire.aim);
        if (fire.delay + flight > TURN_SECONDS) {
            return `Com ${fmt(flight)} s de voo, o projétil não cai dentro dos ${TURN_SECONDS} s do turno.`;
        }
    }
    if (move) {
        if (!state.threat) return 'Não há ameaça para evadir.';
        if (move.speed === null || move.speed <= 0) return 'Velocidade inválida.';
        if (move.speed > MAX_SPEED) return `O caminhão chega a no máximo ${MAX_SPEED} m/s.`;
    }
    return null;
}

const describeShot = (shot) => {
    const when = `Projétil em ${shot.aim} m aos ${fmt(shot.impact)} s`;
    if (shot.hit) return `${when}: impacto direto no blindado.`;
    const gap = fmt(Math.abs(shot.tankX - shot.aim));
    return shot.tankX > shot.aim
        ? `${when}: tarde demais. O blindado já estava em ${fmt(shot.tankX)} m, ${gap} m à frente.`
        : `${when}: cedo demais. O blindado ainda estava em ${fmt(shot.tankX)} m, faltavam ${gap} m.`;
};

const describeEvasion = (evasion) => {
    if (!evasion.moved) return 'Canhão inimigo atingiu o morteiro, que ficou parado.';
    if (!evasion.hit) return `Morteiro parou em ${fmt(evasion.stop)} m, dentro do abrigo. O tiro inimigo não fez dano.`;
    const gap = fmt(Math.abs(evasion.stop - evasion.shelter));
    const side = Math.abs(evasion.stop - evasion.from) > Math.abs(evasion.shelter - evasion.from) ? 'passou' : 'faltaram';
    return side === 'passou'
        ? `Morteiro passou ${gap} m do abrigo e foi atingido.`
        : `Faltaram ${gap} m para o morteiro chegar ao abrigo. Foi atingido.`;
};

// Plays one turn. `timeline` holds everything the screen needs to animate it.
export function resolveTurn(state, orders, rng = Math.random) {
    const error = checkOrders(state, orders);
    if (error) throw new Error(error);

    const { fire, move } = orders;
    const { tank, mortar, threat } = state;
    const messages = [];
    const timeToBridge = (FIELD.bridge - tank.x) / tank.speed;

    let armor = tank.armor;
    let advance = Math.min(TURN_SECONDS, timeToBridge);
    let shot = null;

    if (fire) {
        const flight = flightTime(mortar.x, fire.aim);
        const impact = fire.delay + flight;
        const tankX = tank.x + tank.speed * Math.min(impact, timeToBridge);
        const hit = impact < timeToBridge && Math.abs(tankX - fire.aim) <= HIT_RADIUS;
        shot = { aim: fire.aim, launch: fire.delay, flight, impact, from: mortar.x, tankX, hit };
        if (hit) armor -= 1;
        if (armor === 0) advance = impact;
        messages.push(describeShot(shot));
    }

    const destroyed = armor === 0;
    const crossed = !destroyed && timeToBridge <= TURN_SECONDS;
    const endX = destroyed ? shot.tankX : tank.x + tank.speed * advance;

    if (crossed) messages.push('O blindado alcançou a ponte.');

    let evasion = null;
    let mortarX = mortar.x;
    let hp = mortar.hp;
    if (threat && !destroyed && !crossed) {
        const direction = Math.sign(threat.shelter - mortar.x);
        const travelled = move ? move.speed * threat.shellTime : 0;
        const stop = Math.min(FIELD.length - 2, Math.max(FIELD.bridge + 20, mortar.x + direction * travelled));
        const hit = Math.abs(stop - threat.shelter) > HIT_RADIUS;
        evasion = { from: mortar.x, stop, shelter: threat.shelter, shellTime: threat.shellTime, moved: Boolean(move), hit };
        mortarX = Math.round(stop);
        if (hit) hp -= 1;
        messages.push(describeEvasion(evasion));
    }

    const ammo = mortar.ammo - (fire ? 1 : 0);
    let status = 'active';
    let reason = null;
    if (destroyed) status = 'won';
    else if (crossed) [status, reason] = ['lost', 'bridge'];
    else if (hp === 0) [status, reason] = ['lost', 'mortar'];
    else if (ammo === 0) [status, reason] = ['lost', 'ammo'];

    const timeline = { tankX: tank.x, tankSpeed: tank.speed, advance, shot, evasion, destroyed };
    const base = { ...state, status, reason, mortar: { x: mortarX, hp, ammo } };

    if (status !== 'active') {
        const log = [...state.log, { turn: state.turn, messages }];
        return { timeline, next: { ...base, tank: { ...tank, x: endX, armor }, threat: null, log } };
    }

    // The enemy reacts: being shot at makes it change pace, so old readings expire.
    let speed = tank.speed;
    if (shot) {
        const paces = shot.hit ? [4, 5, 6] : [5, 6, 7, 8];
        speed = pick(rng, paces.filter((p) => p !== tank.speed));
        messages.push(shot.hit ? 'Blindado danificado: o ritmo dele mudou.' : 'O blindado se assustou e mudou de ritmo.');
    } else {
        messages.push('Sem fogo contra ele, o blindado mantém o ritmo.');
    }

    const { x, reading } = approach(rng, endX, speed);
    const reachedBridge = x >= FIELD.bridge;
    const turn = state.turn + 1;
    if (reachedBridge) messages.push('O blindado alcançou a ponte.');

    return {
        timeline,
        next: {
            ...base,
            turn: reachedBridge ? state.turn : turn,
            status: reachedBridge ? 'lost' : 'active',
            reason: reachedBridge ? 'bridge' : null,
            ap: ACTION_POINTS,
            tank: { x, speed, armor },
            reading,
            scouted: shot ? false : state.scouted,
            threat: turn % 2 === 0 ? newThreat(rng, mortarX) : null,
            log: [...state.log, { turn: state.turn, messages }],
        },
    };
}
