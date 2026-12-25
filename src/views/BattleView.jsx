import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Calculator, Crosshair, Minus, Plus, Radar, Truck } from 'lucide-react';
import TacticalCalculator from '../components/TacticalCalculator';
import Battlefield from '../battle/Battlefield';
import {
    ACTION_POINTS, FIELD, HIT_RADIUS, TURN_SECONDS,
    checkOrders, createBattle, flightTime, fmt, parseValue, resolveTurn, scout,
} from '../battle/engine';

const PAUSE = 2.4; // simulated seconds after each phase, so the result can be seen
const LAUNCH_LEAD = 0.8;
const LAUNCH_TAIL = 1.1;

const REASONS = {
    bridge: 'O blindado alcançou a ponte.',
    mortar: 'O morteiro foi destruído.',
    ammo: 'Acabou a munição e o blindado segue avançando.',
};

const phaseTwoStart = ({ advance, shot }) => Math.max(advance, shot ? shot.impact : 0) + (shot ? PAUSE : 0.4);

const timelineEnd = (timeline) => phaseTwoStart(timeline) + (timeline.evasion ? timeline.evasion.shellTime + PAUSE : 0);

// Quiet stretches are fast-forwarded; launches, impacts and evasions are not.
function playbackRate({ shot, advance, evasion }, t) {
    if (evasion && t >= phaseTwoStart({ shot, advance })) return 1.7;
    if (!shot) return 4;
    if (t < shot.launch - LAUNCH_LEAD) return 4;
    return t < shot.impact + 1.6 ? 1.5 : 3;
}

// Everything on the field at instant `t` of a resolved turn.
function sampleTimeline(timeline, t) {
    const { tankX, tankSpeed, advance, shot, evasion, destroyed } = timeline;
    const phaseTwo = phaseTwoStart(timeline);
    const evading = Boolean(evasion) && t >= phaseTwo;
    const blasts = [];
    let shell = null;
    let camera = 'tank';

    if (shot) {
        const elapsed = t - shot.launch;
        if (elapsed >= 0 && elapsed < shot.flight) shell = { from: shot.from, target: shot.aim, flight: shot.flight, elapsed };
        if (t >= shot.impact) blasts.push({ id: 'shot', x: shot.aim, direct: shot.hit });
        if (elapsed >= -LAUNCH_LEAD) camera = elapsed < LAUNCH_TAIL ? 'mortar' : 'impact';
    }

    let mortarX = null;
    let enemyShell = null;
    if (evading) {
        camera = 'evade';
        const progress = Math.min(1, (t - phaseTwo) / evasion.shellTime);
        mortarX = evasion.from + (evasion.stop - evasion.from) * progress;
        // A sheltered mortar leaves the shell to fall where it used to be.
        const target = evasion.hit ? evasion.stop : evasion.from;
        if (progress < 1) enemyShell = { progress, target };
        else blasts.push({ id: 'enemy', x: target, direct: evasion.hit });
    }

    return {
        tankX: tankX + tankSpeed * Math.min(t, advance),
        destroyed: destroyed && t >= advance,
        mortarX, shell, enemyShell, blasts, shot: camera, evading,
        clock: Math.min(t, Math.max(advance, shot ? shot.impact : 0)),
    };
}

function Pips({ label, value, max, color }) {
    return (
        <div className="flex items-center gap-2" aria-label={`${label}: ${value} de ${max}`}>
            <span className="text-[15px] font-medium text-white/85">{label}</span>
            <span className="flex gap-1">
                {Array.from({ length: max }, (_, i) => (
                    <span key={i} className={`w-3 h-3 rounded-full ${i < value ? color : 'bg-white/20'}`} />
                ))}
            </span>
        </div>
    );
}

function Panel({ icon, title, active, children }) {
    return (
        <section className={`flex-1 min-w-[210px] rounded-xl px-3 py-2 backdrop-blur-md transition-colors ${active ? 'bg-[#22301f]/95 ring-2 ring-[#ffd23f]' : 'bg-[#171d16]/85'}`}>
            <h2 className="flex items-center gap-2 text-[17px] leading-6 font-semibold text-white">
                {icon}{title}<span className="ml-auto text-sm font-normal text-white/60">1 ação</span>
            </h2>
            <div className="text-[15px] leading-5 text-white/85">{children}</div>
        </section>
    );
}

function ValueField({ id, label, unit, value, onChange }) {
    return (
        <label htmlFor={id} className="flex items-center gap-2 mt-1.5">
            <span className="flex-1 whitespace-nowrap">{label}</span>
            <input
                id={id} type="text" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)}
                className="w-[72px] h-9 rounded-lg bg-[#f4ecd8] border-2 border-transparent focus:border-[#ffd23f] outline-none text-center text-xl font-semibold text-[#1c2119] tabular-nums"
            />
            <span className="w-8">{unit}</span>
        </label>
    );
}

const PRIMARY = 'rounded-xl bg-[#ffd23f] text-[#2b2107] text-lg font-semibold hover:bg-[#ffdf70] active:translate-y-px disabled:opacity-40 disabled:pointer-events-none';

function Dialog({ title, children, action, onAction }) {
    return (
        <div className="absolute inset-0 z-30 flex items-center p-4 sm:pl-8 bg-gradient-to-r from-[#11160f]/90 via-[#11160f]/55 to-transparent">
            <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl bg-[#171d16]/90 backdrop-blur-md p-5">
                <h1 className="text-[34px] leading-none font-bold text-white mb-3">{title}</h1>
                <div className="text-[16px] leading-snug text-white/90 space-y-2">{children}</div>
                <button autoFocus onClick={onAction} className={`${PRIMARY} mt-4 w-full h-12`}>{action}</button>
            </div>
        </div>
    );
}

export default function BattleView({ onExit }) {
    const [battle, setBattle] = useState(() => createBattle());
    const [battleId, setBattleId] = useState(1);
    const [screen, setScreen] = useState('briefing'); // briefing | plan | running
    const [pending, setPending] = useState(null); // turn being played: { timeline, next }
    const [time, setTime] = useState(0);
    const [aim, setAim] = useState(100);
    const [delayText, setDelayText] = useState('');
    const [speedText, setSpeedText] = useState('');
    const [showCalc, setShowCalc] = useState(false);
    const controls = useRef(null);
    const skip = useRef(false);

    useEffect(() => {
        if (!pending) return undefined;
        const { timeline, next } = pending;
        const end = timelineEnd(timeline);
        let frame = 0;
        let last = performance.now();
        let t = 0;
        skip.current = false;
        const tick = (now) => {
            t += Math.min(0.1, (now - last) / 1000) * playbackRate(timeline, t);
            last = now;
            if (t < end && !skip.current) {
                setTime(t);
                frame = requestAnimationFrame(tick);
                return;
            }
            setBattle(next);
            setPending(null);
            setTime(0);
            setDelayText('');
            setSpeedText('');
            setAim((current) => (current <= next.tank.x
                ? Math.min(FIELD.aimMax, Math.ceil((next.tank.x + 1) / FIELD.aimStep) * FIELD.aimStep)
                : current));
            setScreen('plan');
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [pending]);

    const { tank, mortar, threat, reading, scouted } = battle;
    const active = battle.status === 'active';
    const planning = screen === 'plan' && active;
    const orders = {
        fire: delayText.trim() ? { aim, delay: parseValue(delayText) } : null,
        move: speedText.trim() ? { speed: parseValue(speedText) } : null,
    };
    const problem = checkOrders(battle, orders);
    const apLeft = battle.ap - (orders.fire ? 1 : 0) - (orders.move ? 1 : 0);

    const execute = () => {
        setPending(resolveTurn(battle, orders));
        setTime(0);
        setShowCalc(false);
        setScreen('running');
    };

    const restart = () => {
        setBattle(createBattle());
        setBattleId(battleId + 1);
        setAim(100);
        setScreen('plan');
    };

    const sample = useMemo(() => (pending ? sampleTimeline(pending.timeline, time) : null), [pending, time]);
    const struck = (id) => sample?.blasts.some((blast) => blast.id === id && blast.direct) ? 1 : 0;
    const armor = tank.armor - struck('shot');
    const mortarHp = mortar.hp - struck('enemy');
    const won = battle.status === 'won';

    const field = useMemo(() => {
        const rest = { battleId, armor, mortarHp, threat };
        if (sample) return { ...rest, ...sample, mortarX: sample.mortarX ?? mortar.x, aim: pending.timeline.shot ? aim : null };
        return {
            ...rest, tankX: tank.x, mortarX: mortar.x, destroyed: won, shell: null, enemyShell: null, blasts: [],
            aim: active ? aim : null, shot: active ? 'plan' : 'end',
        };
    }, [battleId, armor, mortarHp, threat, sample, mortar.x, tank.x, pending, aim, won, active]);

    const lastEntry = battle.log[battle.log.length - 1];

    return (
        <div className="relative w-full h-full overflow-hidden bg-[#c9a77c] font-battle text-white">
            <Battlefield state={field} controlsRef={controls} onAim={planning ? setAim : null} />

            <header className="absolute inset-x-0 top-0 z-10 flex flex-wrap items-center gap-x-5 gap-y-1 px-3 pt-2 pb-5 bg-gradient-to-b from-[#11160f]/85 to-transparent pointer-events-none">
                {onExit && (
                    <button onClick={onExit} aria-label="Sair da batalha" className="pointer-events-auto w-9 h-8 -mr-3 flex items-center justify-center hover:text-[#ffd23f]"><ArrowLeft size={20} /></button>
                )}
                <strong className="text-xl leading-8 font-bold">Turno {battle.turn}</strong>
                <Pips label="Ações" value={Math.max(0, apLeft)} max={ACTION_POINTS} color="bg-white" />
                <Pips label="Munição" value={mortar.ammo} max={5} color="bg-[#ffd23f]" />
                <Pips label="Morteiro" value={mortarHp} max={2} color="bg-[#8ed081]" />
                <Pips label="Blindado" value={armor} max={3} color="bg-[#ff6a45]" />
                {screen === 'running' ? (
                    <button onClick={() => { skip.current = true; }} className="pointer-events-auto ml-auto h-8 px-3 rounded-lg bg-[#171d16]/80 text-[15px] font-medium hover:bg-[#2a3427]">Pular</button>
                ) : (
                    <button onClick={() => setShowCalc(true)} className="pointer-events-auto ml-auto h-8 px-3 flex items-center gap-1.5 rounded-lg bg-[#171d16]/80 text-[15px] font-medium hover:bg-[#2a3427]"><Calculator size={16} />Calculadora</button>
                )}
            </header>

            {sample && (
                <div className="absolute bottom-3 left-4 z-10 text-[40px] leading-none font-bold tabular-nums [text-shadow:0_2px_8px_#000a]">
                    {sample.evading ? 'Contra-ataque' : `${fmt(sample.clock)} s`}
                </div>
            )}

            {planning && (
                <div ref={controls} className="absolute inset-x-0 bottom-0 z-10 max-h-[62%] overflow-y-auto p-2 pt-0">
                    {lastEntry && (
                        <div aria-live="polite" className="mb-1.5 px-1 text-[15px] leading-[18px] font-medium [text-shadow:0_1px_4px_#000,0_0_2px_#000]">
                            {lastEntry.messages.join(' ')}
                        </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                        <Panel icon={<Radar size={18} />} title="Reconhecer" active={scouted}>
                            {scouted ? (
                                <dl className="mt-1 grid grid-cols-2 gap-x-3">
                                    <dt>Há {reading.dt} s</dt><dt>Agora</dt>
                                    <dd className="text-[26px] leading-8 font-semibold text-white tabular-nums">{fmt(reading.x)} m</dd>
                                    <dd className="text-[26px] leading-8 font-semibold text-white tabular-nums">{fmt(tank.x)} m</dd>
                                    <dd className="col-span-2 text-white/65">Ritmo constante neste turno.</dd>
                                </dl>
                            ) : (
                                <>
                                    <p className="mt-0.5">Blindado em <strong className="text-white">{fmt(tank.x)} m</strong>, ritmo desconhecido.</p>
                                    <button onClick={() => setBattle(scout(battle))} disabled={apLeft < 1} className="mt-2 h-9 w-full rounded-lg bg-white/15 text-base font-semibold hover:bg-white/25 disabled:opacity-40 disabled:pointer-events-none">Enviar drone</button>
                                </>
                            )}
                        </Panel>

                        <Panel icon={<Crosshair size={18} />} title="Disparar" active={Boolean(orders.fire)}>
                            <div className="flex items-center gap-1 mt-0.5">
                                <span className="flex-1">Mira</span>
                                <button aria-label="Recuar mira 10 metros" onClick={() => setAim(Math.max(FIELD.aimMin, aim - FIELD.aimStep))} className="w-9 h-8 rounded-lg flex items-center justify-center bg-white/15 hover:bg-white/25"><Minus size={16} /></button>
                                <strong className="w-16 text-center text-xl font-semibold tabular-nums">{aim} m</strong>
                                <button aria-label="Avançar mira 10 metros" onClick={() => setAim(Math.min(FIELD.aimMax, aim + FIELD.aimStep))} className="w-9 h-8 rounded-lg flex items-center justify-center bg-white/15 hover:bg-white/25"><Plus size={16} /></button>
                            </div>
                            <p>Voo até lá: <strong className="text-white">{fmt(flightTime(mortar.x, aim))} s</strong></p>
                            <ValueField id="delay" label="Atirar aos" unit="s" value={delayText} onChange={setDelayText} />
                        </Panel>

                        <Panel icon={<Truck size={18} />} title="Evadir" active={Boolean(orders.move)}>
                            {threat ? (
                                <>
                                    <p className="font-medium text-[#ffab91]">Ele atira no fim do turno.</p>
                                    <p>Tiro chega em <strong className="text-white">{threat.shellTime} s</strong>. De <strong className="text-white">{mortar.x} m</strong> ao abrigo em <strong className="text-white">{threat.shelter} m</strong>.</p>
                                    <ValueField id="speed" label="Dirigir a" unit="m/s" value={speedText} onChange={setSpeedText} />
                                </>
                            ) : (
                                <p className="mt-0.5">O canhão ainda não está apontado para você.</p>
                            )}
                        </Panel>

                        <div className="flex-1 min-w-[130px] sm:max-w-[190px] flex flex-col justify-end gap-1">
                            {problem && <p aria-live="polite" className="rounded-lg bg-[#7d2413]/90 px-2 py-1 text-sm leading-4">{problem}</p>}
                            <button onClick={execute} disabled={Boolean(problem)} className={`${PRIMARY} h-14`}>
                                {orders.fire || orders.move ? 'Executar turno' : 'Passar o turno'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showCalc && <TacticalCalculator onClose={() => setShowCalc(false)} />}

            {screen === 'briefing' && (
                <Dialog title="Segure a ponte" action="Assumir o comando" onAction={() => setScreen('plan')}>
                    <p>Um blindado avança para a ponte em {FIELD.bridge} m. Seu morteiro é a única defesa: 3 impactos o destroem, e você tem 5 projéteis.</p>
                    <p>Cada turno dura {TURN_SECONDS} s e dá {ACTION_POINTS} ações. Meça o avanço com o drone, mire um ponto da estrada e decida quando disparar. O projétil demora a chegar e precisa cair a até {HIT_RADIUS} m do centro do alvo.</p>
                    <p>De dois em dois turnos ele atira de volta. O caminhão roda até o tiro chegar: escolha a velocidade que o deixa dentro do abrigo.</p>
                </Dialog>
            )}

            {screen === 'plan' && !active && (
                <Dialog title={won ? 'A ponte é nossa' : 'A ponte caiu'} action="Nova batalha" onAction={restart}>
                    <p>{won ? `Blindado destruído no turno ${battle.turn}, com ${mortar.ammo} de 5 projéteis restantes.` : REASONS[battle.reason]}</p>
                    <ul className="space-y-1 text-[15px]">
                        {battle.log.map((entry) => (
                            <li key={entry.turn}><strong className="text-white">Turno {entry.turn}.</strong> {entry.messages.join(' ')}</li>
                        ))}
                    </ul>
                </Dialog>
            )}
        </div>
    );
}
