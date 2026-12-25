import { FIELD } from './engine';

const GROUND = 84;
const GRAVITY = 9.8;

function Tank({ x, armor, destroyed }) {
    return (
        <g transform={`translate(${x} ${GROUND})`}>
            {destroyed ? (
                <g>
                    <path d="M-6 0 L-5 -3 L5 -2.5 L6 0 Z" fill="#292524" />
                    <circle cx="-1" cy="-6" r="3.5" fill="#f97316" opacity="0.85" />
                    <circle cx="1.5" cy="-11" r="4.5" fill="#57534e" opacity="0.7" />
                    <circle cx="0" cy="-18" r="6" fill="#44403c" opacity="0.45" />
                </g>
            ) : (
                <g>
                    <rect x="-6" y="-2.6" width="12" height="2.6" rx="1.3" fill="#1c1917" />
                    {[-4, -1.3, 1.3, 4].map((cx) => <circle key={cx} cx={cx} cy="-1.3" r="0.8" fill="#78716c" />)}
                    <path d="M-6 -2.6 L-4.5 -4.8 L5 -4.8 L6.4 -2.6 Z" fill="#9a3412" />
                    <path d="M-2.6 -4.8 L-2 -7 L2 -7 L2.8 -4.8 Z" fill="#c2410c" />
                    <rect x="2" y="-6.6" width="7" height="0.9" fill="#c2410c" />
                    {armor < 3 && <circle cx="-4.5" cy="-7.5" r="1.8" fill="#57534e" opacity="0.7" />}
                    {armor < 2 && <circle cx="-5.5" cy="-11" r="2.6" fill="#44403c" opacity="0.6" />}
                </g>
            )}
        </g>
    );
}

function Mortar({ x }) {
    return (
        <g transform={`translate(${x} ${GROUND})`}>
            <rect x="-6" y="-4" width="12" height="2.4" rx="0.6" fill="#0e7490" />
            <rect x="3" y="-6.6" width="3.2" height="3" rx="0.6" fill="#06b6d4" />
            <path d="M-1.5 -4 L-5.5 -9.5 L-4 -10.4 L0.6 -4 Z" fill="#2dd4bf" />
            <circle cx="-3.5" cy="-1.3" r="1.4" fill="#0f172a" stroke="#64748b" strokeWidth="0.5" />
            <circle cx="3.5" cy="-1.3" r="1.4" fill="#0f172a" stroke="#64748b" strokeWidth="0.5" />
        </g>
    );
}

function Tag({ x, y, color, children }) {
    // Keeps labels inside the frame at both ends of the field.
    const anchor = x < 25 ? 'start' : x > FIELD.length - 25 ? 'end' : 'middle';
    return <text x={x} y={y} fill={color} fontSize="6.2" fontWeight="700" textAnchor={anchor}>{children}</text>;
}

// Side view of the battlefield, drawn to scale: 1 unit = 1 metre.
export default function Battlefield({ tank, mortarX, threat, aim, shell, blasts, enemyShell, onAim }) {
    const pickAim = (event) => {
        if (!onAim) return;
        const svg = event.currentTarget;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
        const snapped = Math.round(point.x / FIELD.aimStep) * FIELD.aimStep;
        onAim(Math.min(FIELD.aimMax, Math.max(FIELD.aimMin, snapped)));
    };

    let shellPoint = null;
    if (shell) {
        const { from, target, flight, elapsed } = shell;
        shellPoint = {
            x: from + (target - from) * (elapsed / flight),
            y: GROUND - 5 - (GRAVITY * elapsed * (flight - elapsed)) / 2,
        };
    }

    const marks = [];
    for (let x = 0; x <= FIELD.length; x += 40) marks.push(x);

    return (
        <svg
            viewBox={`0 0 ${FIELD.length} 100`}
            className={`block w-full h-full ${onAim ? 'cursor-crosshair' : ''}`}
            preserveAspectRatio="xMidYMax meet"
            onClick={pickAim}
            role="img"
            aria-label={`Campo de batalha. Blindado em ${Math.round(tank.x)} metros, ponte em ${FIELD.bridge} metros, morteiro em ${Math.round(mortarX)} metros.`}
        >
            <defs>
                <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#0b1a2e" />
                    <stop offset="0.75" stopColor="#1e4356" />
                    <stop offset="1" stopColor="#c2683a" />
                </linearGradient>
            </defs>
            <rect x="-400" y="-200" width="1200" height="300" fill="#0b1a2e" />
            <rect x="-400" width="1200" height={GROUND} fill="url(#sky)" />
            <path d="M-400 70 L-60 60 L0 66 L40 52 L78 64 L120 46 L170 66 L215 54 L262 67 L310 50 L352 64 L400 55 L480 66 L800 60 L800 84 L-400 84 Z" fill="#16303f" />
            <path d="M-400 78 L0 77 L60 71 L130 78 L210 73 L290 79 L370 72 L400 76 L800 78 L800 84 L-400 84 Z" fill="#12232f" />

            <rect x="-400" y={GROUND} width="1200" height="60" fill="#292a26" />
            <rect x="-400" y={GROUND} width="1200" height="1.6" fill="#5b5446" />

            {/* Bridge over the river: the line the enemy must not reach */}
            <path d={`M${FIELD.bridge} ${GROUND} L${FIELD.bridge + 4} 100 L${FIELD.bridge + 14} 100 L${FIELD.bridge + 18} ${GROUND} Z`} fill="#0e7490" />
            <rect x={FIELD.bridge - 1} y={GROUND - 1} width="20" height="2.4" fill="#a8a29e" />
            <path d={`M${FIELD.bridge} ${GROUND - 1} L${FIELD.bridge + 4} ${GROUND - 8} L${FIELD.bridge + 14} ${GROUND - 8} L${FIELD.bridge + 18} ${GROUND - 1}`} fill="none" stroke="#a8a29e" strokeWidth="1.2" />
            <Tag x={FIELD.bridge + 9} y={GROUND - 12} color="#e7e5e4">Ponte</Tag>

            {marks.map((x) => (
                <g key={x}>
                    <rect x={x - 0.3} y={GROUND + 1.6} width="0.6" height="2.6" fill="#a8a29e" />
                    {x !== FIELD.bridge && (
                        <text x={x === 0 ? 1 : x === FIELD.length ? x - 1 : x} y={GROUND + 11} fill="#d6d3d1" fontSize="6"
                            textAnchor={x === 0 ? 'start' : x === FIELD.length ? 'end' : 'middle'}>{x}</text>
                    )}
                </g>
            ))}
            <text x={FIELD.bridge - 3} y={GROUND + 11} fill="#d6d3d1" fontSize="6" textAnchor="end">{FIELD.bridge}</text>

            {threat && (
                <g>
                    <path d={`M${threat.shelter - 8} ${GROUND} L${threat.shelter - 6} ${GROUND - 6} L${threat.shelter + 6} ${GROUND - 6} L${threat.shelter + 8} ${GROUND} Z`} fill="none" stroke="#2dd4bf" strokeWidth="0.9" strokeDasharray="2 1.4" />
                    <Tag x={threat.shelter} y={GROUND - 26} color="#5eead4">Abrigo {threat.shelter}</Tag>
                    <line x1={threat.shelter} x2={threat.shelter} y1={GROUND - 24} y2={GROUND - 7} stroke="#2dd4bf" strokeWidth="0.4" />
                </g>
            )}

            {aim !== null && (
                <g>
                    <line x1={aim} x2={aim} y1="43" y2={GROUND} stroke="#fde047" strokeWidth="0.6" strokeDasharray="2 2" />
                    <path d={`M${aim - 3} ${GROUND} h6 M${aim} ${GROUND - 3} v5`} stroke="#fde047" strokeWidth="1" />
                    <Tag x={aim} y={40} color="#fde047">Mira {aim}</Tag>
                </g>
            )}

            <Mortar x={mortarX} />
            <Tag x={mortarX} y={GROUND - 13} color="#67e8f9">{Math.round(mortarX)}</Tag>
            <Tank x={tank.x} armor={tank.armor} destroyed={tank.destroyed} />
            {!tank.destroyed && <Tag x={tank.x} y={GROUND - 15} color="#fdba74">{Math.round(tank.x)}</Tag>}

            {shellPoint && <circle cx={shellPoint.x} cy={shellPoint.y} r="1.5" fill="#fef08a" />}
            {enemyShell !== null && <circle cx={enemyShell} cy={GROUND - 7} r="1.3" fill="#fb923c" />}
            {blasts.map((blast) => (
                <g key={blast.id} opacity={Math.max(0, 1 - blast.age / 2)}>
                    <circle cx={blast.x} cy={GROUND - 2} r={3 + blast.age * 5} fill="#f97316" opacity="0.6" />
                    <circle cx={blast.x} cy={GROUND - 2} r={2 + blast.age * 2.5} fill="#fef08a" />
                </g>
            ))}
        </svg>
    );
}
