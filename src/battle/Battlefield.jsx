import { useEffect, useRef, useState } from 'react';
import { FIELD } from './engine';
import { BattleScene } from './scene/BattleScene';

const MARKS = [];
for (let x = 0; x <= FIELD.length; x += 40) if (x !== FIELD.bridge) MARKS.push(x);

// Labels in order of importance: on collision, later ones move away or, for marks, hide.
function labelTargets(scene) {
    const { tankX, mortarX, threat, aim, shot, destroyed } = scene.state;
    const wide = shot === 'plan';
    return [
        !destroyed && { id: 'tank', x: tankX, y: 3.6 * scene.tankScale, text: `${Math.round(tankX)} m` },
        (wide || shot === 'evade') && { id: 'mortar', x: mortarX, y: 5.6 * scene.truckScale, text: `${Math.round(mortarX)} m` },
        threat && (wide || shot === 'evade') && { id: 'shelter', x: threat.shelter, y: 7 * scene.truckScale, text: `Abrigo ${threat.shelter} m` },
        aim !== null && (wide || shot === 'impact') && { id: 'aim', x: aim, y: wide ? 34 : 0, z: wide ? 0 : 10, text: `Mira ${aim} m` },
        wide && { id: 'bridge', x: FIELD.bridge + 9, y: 9, text: `Ponte ${FIELD.bridge} m` },
        ...MARKS.map((x) => ({ id: `mark${x}`, x, y: 0, z: 13, text: String(x), mark: true })),
    ].filter(Boolean);
}

function placeLabels(scene, nodes) {
    const placed = [];
    const seen = new Set();
    for (const target of labelTargets(scene)) {
        const node = nodes[target.id];
        const point = scene.project(target.x, target.y, target.z);
        if (!node || !point || point.x < -30 || point.x > scene.width + 30) continue;
        const width = target.text.length * (target.mark ? 7 : 8.5) + (target.mark ? 2 : 16);
        const height = target.mark ? 14 : 24;
        const collides = () => placed.some((p) => Math.abs(p.x - point.x) < (p.width + width) / 2 && Math.abs(p.y - point.y) < (p.height + height) / 2);
        if (!target.mark) point.y = Math.max(62, point.y - 14);
        for (let i = 0; i < 12 && !target.mark && collides(); i++) {
            if (point.y > 74) point.y -= 12;
            else point.x += 14;
        }
        if (target.mark && (collides() || point.y > scene.height - scene.inset - 8)) continue;
        if (!target.mark) point.x = Math.min(scene.width - width / 2 - 4, Math.max(width / 2 + 4, point.x));
        if (point.x < 0 || point.x > scene.width) continue;
        placed.push({ ...point, width, height });
        seen.add(target.id);
        if (node.textContent !== target.text) node.textContent = target.text;
        node.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
    for (const [id, node] of Object.entries(nodes)) if (node) node.style.visibility = seen.has(id) ? 'visible' : 'hidden';
}

const LABEL_STYLE = {
    tank: 'bg-[#b8321c] text-white',
    mortar: 'bg-[#35553a] text-white',
    shelter: 'bg-[#efe4c8] text-[#24301f]',
    aim: 'bg-[#ffd23f] text-[#2b2107]',
    bridge: 'bg-[#1d1a16]/80 text-white',
};

// 3D view of the battlefield, to scale along the road: 1 unit = 1 metre.
export default function Battlefield({ state, controlsRef, onAim }) {
    const host = useRef(null);
    const sceneRef = useRef(null);
    const labels = useRef({});
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let scene;
        try {
            scene = new BattleScene(host.current, { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
        } catch (error) {
            console.error('WebGL unavailable:', error);
            queueMicrotask(() => setFailed(true));
            return undefined;
        }
        sceneRef.current = scene;
        scene.renderer.setAnimationLoop(() => {
            // React detaches the refs a moment before the effect is cleaned up.
            if (!host.current) return;
            const controls = controlsRef.current?.getBoundingClientRect();
            const bottom = host.current.getBoundingClientRect().bottom;
            scene.setInset(controls ? Math.max(0, bottom - controls.top) : 0);
            scene.render();
            if (scene.state) placeLabels(scene, labels.current);
        });
        return () => {
            scene.renderer.setAnimationLoop(null);
            scene.dispose();
            sceneRef.current = null;
        };
    }, [controlsRef]);

    useEffect(() => {
        sceneRef.current?.setState(state);
    }, [state]);

    const pickAim = (event) => {
        const x = sceneRef.current?.pick(event.clientX, event.clientY);
        if (x === null || x === undefined) return;
        const snapped = Math.round(x / FIELD.aimStep) * FIELD.aimStep;
        onAim(Math.min(FIELD.aimMax, Math.max(FIELD.aimMin, snapped)));
    };

    return (
        <div
            role="img"
            aria-label={`Campo de batalha. Blindado em ${Math.round(state.tankX)} metros, ponte em ${FIELD.bridge} metros, morteiro em ${Math.round(state.mortarX)} metros.`}
            className={`absolute inset-0 overflow-hidden ${onAim ? 'cursor-crosshair' : ''}`}
            onClick={onAim ? pickAim : undefined}
        >
            <div ref={host} className="absolute inset-0" />
            {['tank', 'mortar', 'shelter', 'aim', 'bridge'].map((id) => (
                <span key={id} ref={(node) => { labels.current[id] = node; }}
                    className={`absolute left-0 top-0 invisible pointer-events-none whitespace-nowrap rounded-md px-2 py-0.5 text-[15px] leading-tight font-semibold tabular-nums shadow-md ${LABEL_STYLE[id]}`} />
            ))}
            {MARKS.map((x) => (
                <span key={x} ref={(node) => { labels.current[`mark${x}`] = node; }}
                    className="absolute left-0 top-0 invisible pointer-events-none text-[13px] font-semibold text-white tabular-nums [text-shadow:0_1px_3px_#000,0_0_2px_#000]" />
            ))}
            {failed && (
                <p className="absolute inset-x-6 top-16 text-center text-white">
                    Este navegador não conseguiu abrir o cenário 3D. A batalha continua pelos dados dos painéis.
                </p>
            )}
        </div>
    );
}
