import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Calculator, Crosshair, Radar, Truck } from 'lucide-react';
import TacticalCalculator from '../components/TacticalCalculator';
import Battlefield from '../battle/Battlefield';
import {
    ACTION_POINTS, FIELD, HIT_RADIUS, TURN_SECONDS,
    checkOrders, createBattle, flightTime, fmt, parseValue, resolveTurn, scout,
} from '../battle/engine';

const PLAYBACK_SPEED = 2.5;
const PAUSE = 1.5; // simulated seconds after each phase, so the result can be seen

const REASONS = {
    bridge: 'O blindado alcançou a ponte.',
    mortar: 'O morteiro foi destruído.',
    ammo: 'Acabou a munição e o blindado segue avançando.',
};

// Everything on the field at instant `t` of a resolved turn.
function sampleTimeline(timeline, t) {
    const { tankX, tankSpeed, advance, shot, evasion, destroyed } = timeline;
    const phaseTwo = Math.max(advance, shot?.impact ?? 0) + PAUSE;
    const blasts = [];
    let shell = null;

    if (shot) {
        const elapsed = t - shot.launch;
        if (elapsed >= 0 && elapsed < shot.flight) shell = { from: shot.from, target: shot.aim, flight: shot.flight, elapsed };
        if (t >= shot.impact) blasts.push({ id: 'shot', x: shot.aim, age: t - shot.impact });
    }

    const tank = { x: tankX + tankSpeed * Math.min(t, advance), destroyed: destroyed && t >= advance };
    let mortarX = null;
    let enemyShell = null;
    if (evasion) {
        const progress = Math.min(1, Math.max(0, (t - phaseTwo) / evasion.shellTime));
        mortarX = evasion.from + (evasion.stop - evasion.from) * progress;
        if (progress > 0 && progress < 1) enemyShell = tank.x + (mortarX - tank.x) * progress;
        if (progress === 1) {
            // A sheltered mortar leaves the shell to fall where it used to be.
            blasts.push({ id: 'enemy', x: evasion.hit ? evasion.stop : evasion.from, age: t - phaseTwo - evasion.shellTime });
        }
    }

    const end = evasion ? phaseTwo + evasion.shellTime + PAUSE : phaseTwo;
    return { tank, mortarX, shell, enemyShell, blasts, end, clock: Math.min(t, advance), evading: Boolean(evasion) && t >= phaseTwo };
}

function Pips({ label, value, max, color }) {
    return (
        <div className="flex items-center gap-1.5" aria-label={`${label}: ${value} de ${max}`}>
            <span className="text-xs text-slate-300">{label}</span>
            <span className="flex gap-0.5">
                {Array.from({ length: max }, (_, i) => (
                    <span key={i} className={`w-2 h-3.5 ${i < value ? color : 'bg-slate-700'}`} />
                ))}
            </span>
        </div>
    );
}

function Card({ icon, title, active, children }) {
    return (
        <section className={`flex-1 min-w-[230px] min-h-[152px] border-t-2 px-3 py-2 bg-tactical-light ${active ? 'border-tactical-neon' : 'border-slate-600'}`}>
            <h2 className="flex items-center gap-2 text-sm font-bold text-white mb-1">
                {icon}{title}<span className="ml-auto text-xs font-medium text-slate-400">1 ação</span>
            </h2>
            <div className="text-[13px] leading-snug text-slate-300">{children}</div>
        </section>
    );
}

function ValueField({ id, label, unit, value, onChange, disabled }) {
    return (
        <label htmlFor={id} className="flex items-center gap-2 mt-1">
            <span className="flex-1">{label}</span>
            <input
                id={id} type="text" inputMode="decimal" autoComplete="off" placeholder="—"
                value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
                className="w-16 h-9 bg-slate-900 border border-slate-500 focus:border-tactical-neon outline-none text-center text-base font-bold text-white disabled:opacity-40"
            />
            <span className="w-7 text-slate-400">{unit}</span>
        </label>
    );
}

function Dialog({ title, children, action, onAction }) {
    return (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75">
            <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-xl max-h-full overflow-y-auto bg-tactical-light border-t-4 border-tactical-cyan p-5">
                <h1 className="text-2xl font-black text-white mb-2">{title}</h1>
                <div className="text-sm leading-relaxed text-slate-200 space-y-2">{children}</div>
                <button autoFocus onClick={onAction} className="mt-4 w-full h-11 bg-tactical-neon text-tactical-dark font-bold hover:bg-teal-300">{action}</button>
            </div>
        </div>
    );
}

export default function BattleView({ onExit }) {
    const [battle, setBattle] = useState(() => createBattle());
    const [screen, setScreen] = useState('briefing'); // briefing | plan | running
    const [pending, setPending] = useState(null); // turn being played: { timeline, next }
    const [time, setTime] = useState(0);
    const [aim, setAim] = useState(100);
    const [delayText, setDelayText] = useState('');
    const [speedText, setSpeedText] = useState('');
    const [showCalc, setShowCalc] = useState(false);
    const frame = useRef(0);

    useEffect(() => {
        if (!pending) return undefined;
        const { end } = sampleTimeline(pending.timeline, 0);
        const start = performance.now();
        const tick = (now) => {
            const t = Math.max(0, ((now - start) / 1000) * PLAYBACK_SPEED);
            if (t < end) {
                setTime(t);
                frame.current = requestAnimationFrame(tick);
                return;
            }
            const { next } = pending;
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
        frame.current = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame.current);
    }, [pending]);

    const { tank, mortar, threat, reading, scouted } = battle;
    const planning = screen === 'plan' && battle.status === 'active';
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
        setAim(100);
        setScreen('plan');
    };

    const scene = pending ? sampleTimeline(pending.timeline, time) : null;
    const tankHit = pending?.timeline.shot?.hit && time >= pending.timeline.shot.impact;
    const armor = tank.armor - (tankHit ? 1 : 0);
    const lastEntry = battle.log[battle.log.length - 1];

    return (
        <div className="relative w-full h-full flex flex-col bg-tactical-dark text-slate-200 font-sans overflow-y-auto">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 bg-slate-950">
                {onExit && (
                    <button onClick={onExit} aria-label="Sair da batalha" className="w-8 h-8 -ml-1 flex items-center justify-center text-slate-300 hover:text-white"><ArrowLeft size={18} /></button>
                )}
                <strong className="text-sm text-white">Batalha da ponte</strong>
                <span className="text-xs text-slate-300">Turno {battle.turn}</span>
                <Pips label="Ações" value={Math.max(0, apLeft)} max={ACTION_POINTS} color="bg-tactical-neon" />
                <Pips label="Morteiro" value={mortar.hp} max={2} color="bg-tactical-cyan" />
                <Pips label="Munição" value={mortar.ammo} max={5} color="bg-yellow-300" />
                <Pips label="Blindado" value={armor} max={3} color="bg-tactical-alert" />
                <button onClick={() => setShowCalc(true)} className="ml-auto h-8 px-2 flex items-center gap-1.5 text-xs text-slate-200 hover:text-white"><Calculator size={15} />Calculadora</button>
            </header>

            <div className="relative flex-1 min-h-[150px] bg-[#0b1a2e]">
                <div className="absolute inset-0">
                    <Battlefield
                        tank={{ x: scene?.tank.x ?? tank.x, armor, destroyed: scene?.tank.destroyed ?? battle.status === 'won' }}
                        mortarX={scene?.mortarX ?? mortar.x}
                        threat={threat}
                        aim={battle.status === 'active' && (planning || pending?.timeline.shot) ? aim : null}
                        shell={scene?.shell ?? null}
                        blasts={scene?.blasts ?? []}
                        enemyShell={scene?.enemyShell ?? null}
                        onAim={planning ? setAim : null}
                    />
                </div>
                {scene && (
                    <div className="absolute top-2 left-3 text-white font-bold tabular-nums">
                        {scene.evading ? 'O blindado atira' : `${fmt(scene.clock)} s`}
                    </div>
                )}
                {!scene && lastEntry && (
                    <div aria-live="polite" className="absolute top-2 left-3 right-3 text-[13px] leading-snug text-slate-100">
                        {lastEntry.messages.map((message) => <p key={message}>{message}</p>)}
                    </div>
                )}
            </div>

            <div className={`flex flex-wrap gap-px bg-slate-950 ${planning ? '' : 'opacity-50 pointer-events-none'}`} inert={!planning}>
                <Card icon={<Radar size={15} className="text-tactical-neon" />} title="Reconhecer" active={scouted}>
                    {scouted ? (
                        <>
                            <p>Há {reading.dt} s: <strong className="text-white">{reading.x} m</strong></p>
                            <p>Agora: <strong className="text-white">{fmt(tank.x)} m</strong></p>
                            <p className="text-slate-400">Ele segue nesse ritmo durante o turno.</p>
                        </>
                    ) : (
                        <>
                            <p>Blindado em <strong className="text-white">{fmt(tank.x)} m</strong>. Ritmo desconhecido.</p>
                            <button onClick={() => setBattle(scout(battle))} disabled={apLeft < 1} className="mt-1 h-9 w-full border border-tactical-neon text-tactical-neon font-bold hover:bg-tactical-neon hover:text-tactical-dark disabled:opacity-40 disabled:pointer-events-none">Enviar drone</button>
                        </>
                    )}
                </Card>

                <Card icon={<Crosshair size={15} className="text-yellow-300" />} title="Disparar" active={Boolean(orders.fire)}>
                    <div className="flex items-center gap-1">
                        <span className="flex-1">Mira</span>
                        <button aria-label="Recuar mira 10 metros" onClick={() => setAim(Math.max(FIELD.aimMin, aim - FIELD.aimStep))} className="w-9 h-8 bg-slate-700 hover:bg-slate-600 text-white font-bold">−</button>
                        <strong className="w-14 text-center text-white tabular-nums">{aim} m</strong>
                        <button aria-label="Avançar mira 10 metros" onClick={() => setAim(Math.min(FIELD.aimMax, aim + FIELD.aimStep))} className="w-9 h-8 bg-slate-700 hover:bg-slate-600 text-white font-bold">+</button>
                    </div>
                    <p>Voo do projétil até lá: <strong className="text-white">{fmt(flightTime(mortar.x, aim))} s</strong></p>
                    <ValueField id="delay" label="Disparar aos" unit="s" value={delayText} onChange={setDelayText} />
                </Card>

                <Card icon={<Truck size={15} className="text-tactical-cyan" />} title="Evadir" active={Boolean(orders.move)}>
                    {threat ? (
                        <>
                            <p className="text-orange-300">Canhão apontado: ele atira no fim do turno.</p>
                            <p>O tiro chega em <strong className="text-white">{threat.shellTime} s</strong>. Você está em <strong className="text-white">{mortar.x} m</strong>, o abrigo em <strong className="text-white">{threat.shelter} m</strong>.</p>
                            <ValueField id="speed" label="Dirigir a" unit="m/s" value={speedText} onChange={setSpeedText} />
                        </>
                    ) : (
                        <p>O blindado ainda não apontou o canhão. Sem ameaça neste turno.</p>
                    )}
                </Card>

                <div className="flex-1 min-w-[150px] flex flex-col justify-end gap-1 p-2 bg-tactical-light">
                    <p aria-live="polite" className="text-xs leading-snug text-orange-300">{problem}</p>
                    <button onClick={execute} disabled={Boolean(problem)} className="h-11 bg-tactical-neon text-tactical-dark font-bold hover:bg-teal-300 disabled:opacity-40 disabled:pointer-events-none">
                        {orders.fire || orders.move ? 'Executar turno' : 'Passar o turno'}
                    </button>
                </div>
            </div>

            {showCalc && <TacticalCalculator onClose={() => setShowCalc(false)} />}

            {screen === 'briefing' && (
                <Dialog title="Segure a ponte" action="Assumir o comando" onAction={() => setScreen('plan')}>
                    <p>Um blindado avança para a ponte em {FIELD.bridge} m. Você comanda o único morteiro na outra margem. São necessários 3 impactos para pará-lo, e você tem 5 projéteis.</p>
                    <p>Cada turno dura {TURN_SECONDS} s e lhe dá {ACTION_POINTS} ações. O drone mede o avanço do blindado. O morteiro mira um ponto da estrada, e você decide quando disparar. O projétil demora a chegar, e só conta se cair a até {HIT_RADIUS} m do centro do alvo.</p>
                    <p>De dois em dois turnos, ele atira de volta. Para escapar, o caminhão precisa parar no abrigo no instante em que o tiro chega: nem antes dele, nem depois.</p>
                </Dialog>
            )}

            {screen === 'plan' && battle.status !== 'active' && (
                <Dialog title={battle.status === 'won' ? 'A ponte é nossa' : 'A ponte caiu'} action="Nova batalha" onAction={restart}>
                    <p>{battle.status === 'won' ? `Blindado destruído no turno ${battle.turn}, com ${mortar.ammo} de 5 projéteis restantes.` : REASONS[battle.reason]}</p>
                    <ul className="space-y-1">
                        {battle.log.map((entry) => (
                            <li key={entry.turn}><strong className="text-white">Turno {entry.turn}.</strong> {entry.messages.join(' ')}</li>
                        ))}
                    </ul>
                </Dialog>
            )}
        </div>
    );
}
