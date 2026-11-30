import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

// =====================================================
// PIXEL GRAND PRIX — CIRCUIT, RACING ENGINE, QUIZ, PODIUM
// =====================================================

const $ = id => document.getElementById(id);
const hex = c => "#" + c.toString(16).padStart(6, "0");
const clamp = THREE.MathUtils.clamp;
const wrap = v => ((v % 1) + 1) % 1;
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const shuffle = arr => {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
};
const ordinal = n => {
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return n + "th";
    return n + (["th", "st", "nd", "rd"][n % 10] || "th");
};

// ---------- DOM ----------
const container = $("three-container");

const menuScreen = $("menu-screen");
const selectionScreen = $("selection-screen");
const raceScreen = $("race-screen");
const quizScreen = $("quiz-screen");
const resultsScreen = $("results-screen");

const startButton = $("start-button");
const menuButton = $("menu-button");
const restartButton = $("restart-button");
const backToMenuButton = $("back-to-menu-button");
const confirmSelectionButton = $("confirm-selection-button");

const speedDisplay = $("speed");
const lapDisplay = $("lap");
const positionDisplay = $("position");
const timerDisplay = $("timer");
const raceMessage = $("race-message");
const countdownElement = $("countdown");
const damageIndicator = $("damage-indicator");
const cameraSelect = $("camera-select");

const lbList = $("lb-list");
const lbLap = $("lb-lap");

const quizTitle = $("quiz-title");
const quizProgress = $("quiz-progress");
const questionTopic = $("question-topic");
const questionText = $("question-text");
const answersContainer = $("answers");
const feedback = $("feedback");

const driverGrid = $("driver-grid");
const selectedDriverLabel = $("selected-driver-label");

// =====================================================
// THREE.JS BASE
// =====================================================

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9dc9e5);
scene.fog = new THREE.Fog(0x9dc9e5, 220, 650);

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 1200);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xd9edff, 0x53634a, 2.0));

const SUN_OFFSET = new THREE.Vector3(-130, 190, 100);
const sunlight = new THREE.DirectionalLight(0xfff1d7, 3.1);
sunlight.position.copy(SUN_OFFSET);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(4096, 4096);
sunlight.shadow.camera.left = -300;
sunlight.shadow.camera.right = 300;
sunlight.shadow.camera.top = 300;
sunlight.shadow.camera.bottom = -300;
sunlight.shadow.bias = -0.0002;
scene.add(sunlight);
scene.add(sunlight.target);

// =====================================================
// GAME SETTINGS
// =====================================================

const TOTAL_LAPS = 3;
const TOTAL_DRIVERS = 22;

// Player handling
const MAX_SPEED = 86;          // m/s  (≈ 310 km/h on the HUD)
const ACCELERATION = 24;
const BRAKING = 55;
const DRAG = 4;
const MAX_STEER = 0.45;
const STEER_REF = 38;          // steering authority falls off with speed (downforce keeps it high)
const WHEELBASE = 3.5;
const DAMAGE_FACTOR = 0.7;     // damaged car: -30% power and top speed

// Track
const ROAD_WIDTH = 17;
const TRACK_SAMPLES = 1000;
const WALL_LIMIT = ROAD_WIDTH / 2 + 4.3;   // car centre cannot go past the barriers
const OFFTRACK_LIMIT = ROAD_WIDTH / 2 + 1.6;
const LANE_MAX = ROAD_WIDTH / 2 - 1.6;

// AI difficulty: AI_BASE_PACE is the pace of the best team (1.0 = same top speed as you).
// AI_TIER_STEP is how much slower each lower team is.
const AI_BASE_PACE = 0.975;
const AI_TIER_STEP = 0.004;
const AI_ACCEL = 24;
const AI_CORNER_GRIP = 60;     // lateral acceleration the AI is willing to use in corners
const AI_BRAKING = 38;

// Grid
const GRID_FIRST_ROW = 8;      // metres behind the line for pole
const GRID_SPACING = 4;        // metres between consecutive slots (8 m per column)
const GRID_LATERAL = 3.4;

let gameRunning = false;
let mode = "menu";             // menu | race | podium
let raceTime = 0;
let score = 0;
let correctAnswers = 0;
let damaged = false;
let finishCounter = 0;
let finishCountdown = Infinity;
let lastTime = 0;
let lbTimer = 0;
let quizActive = false;

let currentCameraMode = "tv";
let selectedDriverId = "nor";
let selectedDriver = null;

const keys = {};

// =====================================================
// MATERIALS AND HELPERS
// =====================================================

function material(color, roughness = 0.85, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

const whiteMaterial = material(0xf4f4f0);
const redMaterial = material(0xd82e3e);
const blackMaterial = material(0x151a21);
const darkConcrete = material(0x4c5662);

function addBox(parent, w, h, d, mat, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
}

function labelTexture(text, fg = "#fff", bg = "#182333", w = 512, h = 128, size = 42) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (bg) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
    }
    ctx.fillStyle = fg;
    ctx.font = `bold ${size}px Arial`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function makeTextSprite(text, fg, bg, sx = 9, sy = 2.25) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(text, fg, bg) }));
    sprite.scale.set(sx, sy, 1);
    return sprite;
}

// =====================================================
// TRACK DESIGN
// =====================================================

const trackPoints = [
    [-115, -75], [-75, -115], [-15, -128], [55, -125], [112, -105],
    [150, -70], [165, -25], [150, 12], [118, 35], [80, 28],
    [58, 55], [68, 100], [110, 130], [118, 170], [88, 205],
    [35, 215], [-25, 195], [-65, 160], [-82, 120], [-115, 100],
    [-155, 75], [-190, 35], [-198, -15], [-175, -58], [-145, -80]
].map(([x, z]) => new THREE.Vector3(x, 0, z));

const trackCurve = new THREE.CatmullRomCurve3(trackPoints, true, "catmullrom", 0.32);
const trackLength = trackCurve.getLength();

// Move the start/finish line to the middle of the long top straight.
const N = TRACK_SAMPLES;
const DS = trackLength / N;
let START = 0;
{
    const raw = trackCurve.getSpacedPoints(N);
    let best = Infinity;
    for (let i = 0; i < N; i++) {
        const d = Math.hypot(raw[i].x - 20, raw[i].z + 127);
        if (d < best) { best = d; START = i / N; }
    }
}

function getTrackPoint(progress) {
    return trackCurve.getPointAt(wrap(progress + START));
}

function getTrackTangent(progress) {
    return trackCurve.getTangentAt(wrap(progress + START)).normalize();
}

function getTrackNormal(progress) {
    const t = getTrackTangent(progress);
    return new THREE.Vector3(-t.z, 0, t.x).normalize();
}

// Pre-computed samples (index 0 = start/finish line). Positive lateral = left of travel.
const px = new Float32Array(N), pz = new Float32Array(N);
const tx = new Float32Array(N), tz = new Float32Array(N);
const nx = new Float32Array(N), nz = new Float32Array(N);

for (let i = 0; i < N; i++) {
    const p = getTrackPoint(i / N);
    px[i] = p.x;
    pz[i] = p.z;
}
for (let i = 0; i < N; i++) {
    const dx = px[(i + 1) % N] - px[(i - 1 + N) % N];
    const dz = pz[(i + 1) % N] - pz[(i - 1 + N) % N];
    const len = Math.hypot(dx, dz) || 1;
    tx[i] = dx / len;
    tz[i] = dz / len;
    nx[i] = -tz[i];
    nz[i] = tx[i];
}

// Speed profile for the AI: slower in tight corners, with realistic braking zones.
const speedProfile = new Float32Array(N);
{
    const heading = new Float32Array(N);
    for (let i = 0; i < N; i++) heading[i] = Math.atan2(tx[i], tz[i]);

    const kappa = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        const d = wrapAngle(heading[(i + 4) % N] - heading[(i - 4 + N) % N]);
        kappa[i] = Math.abs(d) / (8 * DS);
    }

    for (let i = 0; i < N; i++) {
        let sum = 0;
        for (let k = -6; k <= 6; k++) sum += kappa[(i + k + N) % N];
        const k = Math.max(sum / 13, 0.0005);
        speedProfile[i] = clamp(Math.sqrt(AI_CORNER_GRIP / k), 22, MAX_SPEED);
    }

    for (let pass = 0; pass < 3; pass++) {
        for (let i = N - 1; i >= 0; i--) {
            const next = speedProfile[(i + 1) % N];
            const v = Math.sqrt(next * next + 2 * AI_BRAKING * DS);
            if (v < speedProfile[i]) speedProfile[i] = v;
        }
    }
}

// Finds the closest track sample near `hint`; returns index, fractional position and lateral offset.
function trackQuery(pos, hint) {
    let best = Infinity;
    let bi = hint;
    for (let k = -40; k <= 40; k++) {
        const i = (hint + k + N) % N;
        const dx = pos.x - px[i];
        const dz = pos.z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < best) { best = d; bi = i; }
    }
    const dx = pos.x - px[bi];
    const dz = pos.z - pz[bi];
    return {
        idx: bi,
        fine: bi + (dx * tx[bi] + dz * tz[bi]) / DS,
        lateral: dx * nx[bi] + dz * nz[bi]
    };
}

// =====================================================
// ROAD GEOMETRY
// =====================================================

function createStrip(offset, width, mat, y) {
    const vertices = [];
    const indices = [];
    const l = offset + width / 2;
    const r = offset - width / 2;

    for (let i = 0; i <= N; i++) {
        const k = i % N;
        vertices.push(
            px[k] + nx[k] * l, y, pz[k] + nz[k] * l,
            px[k] + nx[k] * r, y, pz[k] + nz[k] * r
        );
        if (i < N) {
            const a = i * 2;
            indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    mat.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
}

// Rotation.z for a flat plane whose width must run ACROSS the track.
const acrossRotation = (tX, tZ) => Math.atan2(-tX, -tZ);

function createRoadSurface() {
    createStrip(0, ROAD_WIDTH + 22, material(0x777d72), 0.005);
    createStrip(0, ROAD_WIDTH + 12, material(0x9b9da0), 0.015);
    createStrip(0, ROAD_WIDTH + 7, material(0x252a30), 0.035);
    createStrip(0, ROAD_WIDTH, material(0x30343a, 0.96), 0.065);

    const line = new THREE.MeshBasicMaterial({ color: 0xf4f4f0 });
    createStrip(ROAD_WIDTH / 2 - 0.25, 0.28, line, 0.09);
    createStrip(-(ROAD_WIDTH / 2 - 0.25), 0.28, line, 0.09);
}

function createKerbs() {
    const navy = material(0x0b1f5e);
    const white = material(0xf4f4f0);
    const curbWidth = 1.45;

    for (let i = 0; i < N; i += 3) {
        const c = (i + 1) % N;
        const rotation = Math.atan2(tx[c], tz[c]);

        for (const side of [-1, 1]) {
            const offset = side * (ROAD_WIDTH / 2 + curbWidth / 2);
            const curb = new THREE.Mesh(
                new THREE.BoxGeometry(curbWidth, 0.16, DS * 3 + 0.12),
                (i / 3) % 2 === 0 ? white : navy
            );
            curb.position.set(px[c] + nx[c] * offset, 0.13, pz[c] + nz[c] * offset);
            curb.rotation.y = rotation;
            curb.receiveShadow = true;
            scene.add(curb);
        }
    }
}

function createTrackMarkings() {
    // Chequered start/finish line
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 16; x++) {
            ctx.fillStyle = (x + y) % 2 ? "#ffffff" : "#111111";
            ctx.fillRect(x * 16, y * 16, 16, 16);
        }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const finish = new THREE.Mesh(
        new THREE.PlaneGeometry(ROAD_WIDTH, 2),
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })
    );
    finish.rotation.set(-Math.PI / 2, 0, acrossRotation(tx[0], tz[0]));
    finish.position.set(px[0], 0.12, pz[0]);
    scene.add(finish);

    // Painted grid boxes
    const gridMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    for (let i = 0; i < TOTAL_DRIVERS; i++) {
        const meters = GRID_FIRST_ROW + i * GRID_SPACING + 3.4;
        const rel = -meters / trackLength;
        const p = getTrackPoint(rel);
        const n = getTrackNormal(rel);
        const t = getTrackTangent(rel);
        const lat = i % 2 === 0 ? GRID_LATERAL : -GRID_LATERAL;

        const mark = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.18), gridMat);
        mark.rotation.set(-Math.PI / 2, 0, acrossRotation(t.x, t.z));
        mark.position.set(p.x + n.x * lat, 0.11, p.z + n.z * lat);
        scene.add(mark);
    }

    // Start gantry
    const gantry = new THREE.Group();
    const span = ROAD_WIDTH + 14;
    addBox(gantry, span, 1.1, 1.1, darkConcrete, 0, 9, 0, acrossRotation(tx[0], tz[0]));
    for (const side of [-1, 1]) {
        addBox(gantry, 0.9, 9, 0.9, darkConcrete, nx[0] * side * (span / 2 - 0.5), 4.5, nz[0] * side * (span / 2 - 0.5));
    }
    const sign = makeTextSprite("START / FINISH", "#ffffff", "#ed2939", 12, 3);
    sign.position.set(0, 11.2, 0);
    gantry.add(sign);
    gantry.position.set(px[0], 0, pz[0]);
    scene.add(gantry);
}

function createBarriers() {
    const railMaterial = material(0xb8c1c9, 0.5, 0.35);
    const supportMaterial = material(0x454e58, 0.7, 0.2);

    for (const side of [-1, 1]) {
        const offset = side * (ROAD_WIDTH / 2 + 5.5);

        for (const height of [0.65, 1.25]) {
            const pts = [];
            for (let i = 0; i < N; i += 2) {
                pts.push(new THREE.Vector3(px[i] + nx[i] * offset, height, pz[i] + nz[i] * offset));
            }
            const rail = new THREE.Mesh(
                new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), N, 0.19, 8, true),
                railMaterial
            );
            rail.castShadow = true;
            scene.add(rail);
        }

        for (let i = 0; i < N; i += 9) {
            addBox(scene, 0.28, 1.5, 0.35, supportMaterial, px[i] + nx[i] * offset, 0.65, pz[i] + nz[i] * offset);
        }

        for (let i = 0; i < N; i += 18) {
            const c = (i + 9) % N;
            const panel = new THREE.Mesh(
                new THREE.BoxGeometry(0.22, 0.65, 7),
                (i / 18) % 2 === 0 ? whiteMaterial : redMaterial
            );
            const o = offset - side * 0.05;
            panel.position.set(px[c] + nx[c] * o, 0.85, pz[c] + nz[c] * o);
            panel.rotation.y = Math.atan2(tx[c], tz[c]);
            scene.add(panel);
        }
    }

    // Tyre walls on selected corners
    for (const t of [0.28, 0.42, 0.63, 0.83]) {
        const i = Math.floor(t * N);
        for (const side of [-1, 1]) {
            for (let k = 0; k < 8; k++) {
                const o = side * (ROAD_WIDTH / 2 + 8);
                const along = k * 0.8 - 3;
                const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.25, 8, 14), blackMaterial);
                tyre.rotation.x = Math.PI / 2;
                tyre.position.set(
                    px[i] + nx[i] * o + tx[i] * along,
                    0.45,
                    pz[i] + nz[i] * o + tz[i] * along
                );
                scene.add(tyre);
            }
        }
    }
}

// =====================================================
// SCENERY
// =====================================================

function createGrandstand(x, z, rotation = 0) {
    const stand = new THREE.Group();
    const seats = [material(0xd52c3b), material(0xe8e8e8), material(0x253c5a)];

    addBox(stand, 40, 2, 12, material(0x747e8c), 0, 1, 0);

    for (let row = 0; row < 6; row++) {
        addBox(stand, 38 - row * 0.7, 0.7, 1.5, material(0x667587), 0, 2.1 + row * 0.7, -4 + row * 1.6);
        for (let col = 0; col < 22; col++) {
            const seat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.8), seats[(col + row) % seats.length]);
            seat.position.set(-18 + col * 1.7, 2.6 + row * 0.7, -4 + row * 1.6);
            stand.add(seat);
        }
    }

    addBox(stand, 43, 0.8, 15, material(0x222b37, 0.5, 0.2), 0, 8.8, 0);
    addBox(stand, 0.7, 8, 0.7, darkConcrete, -20, 4, 0);
    addBox(stand, 0.7, 8, 0.7, darkConcrete, 20, 4, 0);

    stand.position.set(x, 0, z);
    stand.rotation.y = rotation;
    scene.add(stand);
}

function createBillboard(x, z, rotation, text, color) {
    const board = new THREE.Group();
    board.add(makeTextSprite(text, "#ffffff", hex(color), 17, 4.2));
    addBox(board, 18, 0.45, 0.8, darkConcrete, 0, -2.3, 0);
    addBox(board, 0.5, 5, 0.5, darkConcrete, -7, -4.5, 0);
    addBox(board, 0.5, 5, 0.5, darkConcrete, 7, -4.5, 0);
    board.position.set(x, 7, z);
    board.rotation.y = rotation;
    scene.add(board);
}

function createTree(x, z, scale = 1) {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 3, 8), material(0x60412c));
    trunk.position.y = 1.5;
    tree.add(trunk);

    for (let i = 0; i < 3; i++) {
        const leaves = new THREE.Mesh(
            new THREE.ConeGeometry(2.5 - i * 0.3, 4.5, 9),
            material(i % 2 ? 0x286c38 : 0x347f43)
        );
        leaves.position.y = 3.3 + i * 1.6;
        tree.add(leaves);
    }

    tree.position.set(x, 0, z);
    tree.scale.setScalar(scale);
    tree.traverse(o => { if (o.isMesh) o.castShadow = true; });
    scene.add(tree);
}

function isClearOfTrack(x, z, minDistance) {
    for (let i = 0; i < N; i += 4) {
        if (Math.hypot(x - px[i], z - pz[i]) <= minDistance) return false;
    }
    return true;
}

function createLightingTower(x, z) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, 16, 8), material(0x606a75, 0.55, 0.35));
    pole.position.set(x, 8, z);
    pole.castShadow = true;
    scene.add(pole);

    const head = new THREE.Group();
    addBox(head, 4, 1, 1.2, material(0x303944), 0, 0, 0);
    for (let i = 0; i < 4; i++) {
        const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 0.65), new THREE.MeshBasicMaterial({ color: 0xfff4cf }));
        lamp.position.set(-1.35 + i * 0.9, 0, 0.62);
        head.add(lamp);
    }
    head.position.set(x, 16, z);
    scene.add(head);
}

function createPaddock() {
    // Outside of the circuit, behind the main straight
    const center = new THREE.Vector3(px[0] - nx[0] * 70, 0, pz[0] - nz[0] * 70);

    const paddock = new THREE.Mesh(new THREE.BoxGeometry(85, 0.25, 40), material(0x777e85));
    paddock.position.set(center.x, 0.02, center.z);
    scene.add(paddock);

    const building = new THREE.Group();
    addBox(building, 32, 7, 12, material(0xd3d7dc), 0, 3.5, 0);
    addBox(building, 34, 0.8, 14, material(0x263141), 0, 7.4, 0);
    addBox(building, 29, 2.3, 0.25, material(0x243e5c), 0, 3.7, 6.1);
    building.position.set(center.x, 0, center.z - 24);
    building.rotation.y = Math.PI;
    scene.add(building);
}

function createEnvironment() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), material(0x588d4a, 1));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.25;
    ground.receiveShadow = true;
    scene.add(ground);

    for (let i = 0; i < 180; i++) {
        const x = (Math.random() - 0.5) * 600;
        const z = (Math.random() - 0.5) * 560;
        if (!isClearOfTrack(x, z, 25)) continue;

        const patch = new THREE.Mesh(
            new THREE.CircleGeometry(2 + Math.random() * 6, 9),
            material(Math.random() > 0.5 ? 0x4c8542 : 0x639c51)
        );
        patch.rotation.x = -Math.PI / 2;
        patch.position.set(x, -0.18, z);
        scene.add(patch);
    }

    let trees = 0;
    for (let attempts = 0; trees < 100 && attempts < 800; attempts++) {
        const x = (Math.random() - 0.5) * 520;
        const z = (Math.random() - 0.5) * 470;
        if (isClearOfTrack(x, z, 35)) {
            createTree(x, z, 0.8 + Math.random() * 0.7);
            trees++;
        }
    }

    // Main grandstand facing the start straight
    createGrandstand(px[0] - nx[0] * 26, pz[0] - nz[0] * 26, Math.PI);
    createGrandstand(-180, -115, 0.3);
    createGrandstand(175, -140, -0.55);
    createGrandstand(195, 115, 1.0);

    createBillboard(-35, -150, 0.1, "BOLIVAR RACING", 0xed2939);
    createBillboard(195, -25, Math.PI / 2, "PIXEL GRAND PRIX", 0x263f61);
    createBillboard(-160, 145, -0.7, "RACE. THINK. WIN.", 0xd5a72c);

    createPaddock();

    [[-200, -80], [15, -160], [190, 35], [-120, 190], [100, 225], [180, -170]]
        .forEach(([x, z]) => createLightingTower(x, z));
}

createEnvironment();
createRoadSurface();
createKerbs();
createTrackMarkings();
createBarriers();

// =====================================================
// FORMULA 1 — 2026 DRIVER GRID
// =====================================================

const drivers = [
    { id: "nor", code: "NOR", number: 1, name: "Lando Norris", team: "McLaren", color: 0xff8000, secondary: 0x182b45 },
    { id: "pia", code: "PIA", number: 81, name: "Oscar Piastri", team: "McLaren", color: 0xff8000, secondary: 0x182b45 },

    { id: "lec", code: "LEC", number: 16, name: "Charles Leclerc", team: "Ferrari", color: 0xe80020, secondary: 0xffffff },
    { id: "ham", code: "HAM", number: 44, name: "Lewis Hamilton", team: "Ferrari", color: 0xe80020, secondary: 0xffffff },

    { id: "ver", code: "VER", number: 3, name: "Max Verstappen", team: "Red Bull", color: 0x183b82, secondary: 0xf5d442 },
    { id: "had", code: "HAD", number: 6, name: "Isack Hadjar", team: "Red Bull", color: 0x183b82, secondary: 0xf5d442 },

    { id: "rus", code: "RUS", number: 63, name: "George Russell", team: "Mercedes", color: 0x00a19c, secondary: 0x17212b },
    { id: "ant", code: "ANT", number: 12, name: "Kimi Antonelli", team: "Mercedes", color: 0x00a19c, secondary: 0x17212b },

    { id: "alo", code: "ALO", number: 14, name: "Fernando Alonso", team: "Aston Martin", color: 0x00665e, secondary: 0xb8e6ce },
    { id: "str", code: "STR", number: 18, name: "Lance Stroll", team: "Aston Martin", color: 0x00665e, secondary: 0xb8e6ce },

    { id: "gas", code: "GAS", number: 10, name: "Pierre Gasly", team: "Alpine", color: 0xf078b5, secondary: 0x1763b5 },
    { id: "col", code: "COL", number: 43, name: "Franco Colapinto", team: "Alpine", color: 0xf078b5, secondary: 0x1763b5 },

    { id: "oco", code: "OCO", number: 31, name: "Esteban Ocon", team: "Haas", color: 0xffffff, secondary: 0xe51c2a },
    { id: "bea", code: "BEA", number: 87, name: "Oliver Bearman", team: "Haas", color: 0xffffff, secondary: 0xe51c2a },

    { id: "law", code: "LAW", number: 30, name: "Liam Lawson", team: "Racing Bulls", color: 0x6699ff, secondary: 0xffffff },
    { id: "lin", code: "LIN", number: 41, name: "Arvid Lindblad", team: "Racing Bulls", color: 0x6699ff, secondary: 0xffffff },

    { id: "alb", code: "ALB", number: 23, name: "Alexander Albon", team: "Williams", color: 0x1266dc, secondary: 0xffffff },
    { id: "sai", code: "SAI", number: 55, name: "Carlos Sainz", team: "Williams", color: 0x1266dc, secondary: 0xffffff },

    { id: "hul", code: "HUL", number: 27, name: "Nico Hulkenberg", team: "Audi", color: 0xe51d35, secondary: 0xffffff },
    { id: "bor", code: "BOR", number: 5, name: "Gabriel Bortoleto", team: "Audi", color: 0xe51d35, secondary: 0xffffff },

    { id: "per", code: "PER", number: 11, name: "Sergio Perez", team: "Cadillac", color: 0xffffff, secondary: 0x202b42 },
    { id: "bot", code: "BOT", number: 77, name: "Valtteri Bottas", team: "Cadillac", color: 0xffffff, secondary: 0x202b42 }
];

const teamOrder = [...new Set(drivers.map(d => d.team))];
selectedDriver = drivers.find(d => d.id === selectedDriverId);

// =====================================================
// SCREENS AND DRIVER SELECTION
// =====================================================

function showScreen(screen) {
    [menuScreen, selectionScreen, raceScreen, quizScreen, resultsScreen]
        .forEach(el => el.classList.add("hidden"));
    screen.classList.remove("hidden");
}

function renderDriverSelection() {
    driverGrid.innerHTML = "";

    drivers.forEach(driver => {
        const card = document.createElement("button");
        card.className = "driver-card" + (driver.id === selectedDriverId ? " selected" : "");
        card.style.setProperty("--team-color", hex(driver.color));
        card.innerHTML = `
            <span class="driver-number">${driver.number}</span>
            <span class="driver-name">${driver.name}</span>
            <span class="driver-team">${driver.team.toUpperCase()}</span>
        `;
        card.addEventListener("click", () => {
            selectedDriverId = driver.id;
            selectedDriver = driver;
            renderDriverSelection();
        });
        driverGrid.appendChild(card);
    });

    selectedDriverLabel.textContent =
        `${selectedDriver.number} · ${selectedDriver.name} — ${selectedDriver.team}`;
}

startButton.addEventListener("click", () => {
    renderDriverSelection();
    showScreen(selectionScreen);
});

backToMenuButton.addEventListener("click", () => showScreen(menuScreen));

confirmSelectionButton.addEventListener("click", () => {
    selectedDriver = drivers.find(d => d.id === selectedDriverId) || drivers[0];
    showScreen(raceScreen);
    resetRace();
    beginCountdown();
});

// =====================================================
// FORMULA 1 CAR MODEL
// =====================================================

const carbonMaterial = material(0x14171c, 0.5, 0.3);
const tyreMaterial = material(0x101216, 0.95);
const rimMaterial = material(0x9aa4af, 0.35, 0.7);
const visorMaterial = new THREE.MeshStandardMaterial({ color: 0x0b1a26, roughness: 0.15, metalness: 0.5 });

function createCar(driver) {
    const car = new THREE.Group();
    const primary = material(driver.color, 0.32, 0.25);
    const secondary = material(driver.secondary, 0.4, 0.2);
    const add = (w, h, d, mat, x, y, z) => addBox(car, w, h, d, mat, x, y, z);

    // Floor, splitter and diffuser
    add(1.7, 0.06, 3.6, carbonMaterial, 0, 0.13, -0.35);
    add(1.2, 0.1, 0.7, carbonMaterial, 0, 0.2, -2.2);

    // Monocoque and long, low nose
    add(0.62, 0.4, 1.7, primary, 0, 0.42, 0.35);
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.27, 1.7, 14), primary);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.34, 1.9);
    nose.castShadow = true;
    car.add(nose);

    // Sidepods with intakes
    for (const s of [-1, 1]) {
        add(0.55, 0.36, 1.9, primary, s * 0.58, 0.36, -0.45);
        add(0.46, 0.26, 0.08, carbonMaterial, s * 0.58, 0.4, 0.52);
        add(0.34, 0.1, 1.3, secondary, s * 0.5, 0.57, -0.6);
    }

    // Engine cover, airbox and shark fin
    add(0.42, 0.46, 1.7, primary, 0, 0.6, -0.95);
    add(0.22, 0.26, 1.2, primary, 0, 0.45, -2.0);
    add(0.34, 0.32, 0.55, primary, 0, 0.88, -0.25);
    add(0.04, 0.4, 1.4, secondary, 0, 0.95, -1.2);

    // Cockpit, driver helmet and HALO
    add(0.4, 0.05, 0.75, carbonMaterial, 0, 0.63, 0.55);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), material(driver.secondary, 0.3, 0.1));
    helmet.position.set(0, 0.8, 0.5);
    car.add(helmet);

    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI), visorMaterial);
    visor.rotation.y = 0;
    visor.position.set(0, 0.82, 0.58);
    visor.scale.set(1, 0.6, 0.6);
    car.add(visor);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.028, 8, 20, Math.PI), carbonMaterial);
    halo.rotation.y = Math.PI / 2;
    halo.position.set(0, 0.62, 0.55);
    car.add(halo);
    const strut = add(0.05, 0.05, 0.45, carbonMaterial, 0, 0.77, 1.0);
    strut.rotation.x = 0.8;

    // Front wing with endplates
    add(2.0, 0.04, 0.42, primary, 0, 0.12, 2.85);
    add(1.9, 0.035, 0.28, secondary, 0, 0.2, 2.75);
    for (const s of [-1, 1]) {
        add(0.04, 0.22, 0.62, secondary, s * 1.0, 0.17, 2.82);
        add(0.06, 0.1, 0.2, carbonMaterial, s * 0.15, 0.2, 2.55);
    }

    // Rear wing, beam wing and pylon
    add(1.0, 0.04, 0.38, primary, 0, 1.0, -2.4);
    add(1.0, 0.035, 0.28, secondary, 0, 1.13, -2.45);
    add(0.9, 0.03, 0.25, carbonMaterial, 0, 0.38, -2.45);
    add(0.08, 0.5, 0.14, carbonMaterial, 0, 0.72, -2.25);
    for (const s of [-1, 1]) add(0.04, 0.5, 0.62, secondary, s * 0.52, 0.95, -2.42);

    // Suspension arms
    for (const s of [-1, 1]) {
        add(0.62, 0.03, 0.05, carbonMaterial, s * 0.62, 0.3, 1.62);
        add(0.62, 0.03, 0.05, carbonMaterial, s * 0.62, 0.24, 1.9);
        add(0.66, 0.03, 0.05, carbonMaterial, s * 0.64, 0.3, -1.62);
        add(0.66, 0.03, 0.05, carbonMaterial, s * 0.64, 0.24, -1.9);
    }

    // Wheels: steering group > spin group > tyre
    const wheels = [];
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe8202a });
    const markMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });

    function createWheel(x, z, radius, width, front) {
        const steer = new THREE.Group();
        steer.position.set(x, radius, z);
        const spin = new THREE.Group();
        steer.add(spin);

        const tyre = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 24), tyreMaterial);
        tyre.rotation.z = Math.PI / 2;
        tyre.castShadow = true;
        spin.add(tyre);

        const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.02, 16), rimMaterial);
        rim.rotation.z = Math.PI / 2;
        spin.add(rim);

        for (const side of [-1, 1]) {
            const stripe = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.8, 0.012, 6, 28), stripeMat);
            stripe.rotation.y = Math.PI / 2;
            stripe.position.x = side * (width / 2 + 0.003);
            spin.add(stripe);

            const mark = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.12, 0.08), markMat);
            mark.position.set(side * (width / 2 + 0.012), radius * 0.38, 0);
            spin.add(mark);
        }

        car.add(steer);
        wheels.push({ steer, spin, front, radius });
    }

    createWheel(-0.92, 1.75, 0.33, 0.3, true);
    createWheel(0.92, 1.75, 0.33, 0.3, true);
    createWheel(-0.95, -1.75, 0.36, 0.4, false);
    createWheel(0.95, -1.75, 0.36, 0.4, false);

    car.traverse(o => { if (o.isMesh) o.castShadow = true; });

    car.userData.wheels = wheels;
    car.userData.helmet = [helmet, visor];
    return car;
}

function animateWheels(car, speed, steer, dt) {
    for (const w of car.userData.wheels) {
        w.spin.rotation.x += (speed * dt) / w.radius;
        if (w.front) w.steer.rotation.y = steer * 1.2;
    }
}

// =====================================================
// RACERS (PLAYER + 21 AI CARS SHARE THE SAME STATE)
// =====================================================

let racers = [];
let player = null;

function makeRacer(driver, isPlayer, pace) {
    const mesh = createCar(driver);
    scene.add(mesh);

    return {
        driver, mesh, isPlayer, pace,
        heading: 0, speed: 0, steer: 0,
        idx: 0, fineLast: 0, dist: 0, lat: 0,
        lapsDone: 0, finished: false, finishPlace: 0,
        wallCd: 0, throttle: 0,
        // AI only
        gridLat: 0, laneBias: (Math.random() - 0.5) * 8, latTarget: 0,
        launchAt: 0.25 + Math.random() * 0.55,
        avoidSide: 1, avoidUntil: 0,
        row: null
    };
}

function createRace() {
    racers.forEach(r => scene.remove(r.mesh));
    racers = [];

    // Qualifying order: stronger teams are usually ahead, with some randomness
    const entries = drivers.map(d => {
        const tier = teamOrder.indexOf(d.team);
        const pace = AI_BASE_PACE - tier * AI_TIER_STEP + (Math.random() - 0.5) * 0.03;
        return { d, pace, q: pace + (Math.random() - 0.5) * 0.02 };
    }).sort((a, b) => b.q - a.q);

    entries.forEach((e, i) => {
        const r = makeRacer(e.d, e.d.id === selectedDriver.id, e.pace);

        const meters = GRID_FIRST_ROW + i * GRID_SPACING;
        const rel = -meters / trackLength;
        const lat = i % 2 === 0 ? GRID_LATERAL : -GRID_LATERAL;

        const p = getTrackPoint(rel);
        const n = getTrackNormal(rel);
        const t = getTrackTangent(rel);

        r.mesh.position.set(p.x + n.x * lat, 0.08, p.z + n.z * lat);
        r.heading = Math.atan2(t.x, t.z);
        r.mesh.rotation.y = r.heading;

        r.idx = Math.round(wrap(rel) * N) % N;
        const q = trackQuery(r.mesh.position, r.idx);
        r.idx = q.idx;
        r.fineLast = q.fine;
        r.lat = q.lateral;
        r.dist = rel;
        r.gridLat = lat;
        r.latTarget = lat;

        racers.push(r);
    });

    player = racers.find(r => r.isPlayer);
}

// =====================================================
// KEYBOARD AND CAMERA
// =====================================================

window.addEventListener("keydown", event => {
    keys[event.code] = true;

    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
        event.preventDefault();
    }

    if (event.code === "KeyM") setMuted(!audio.muted);
    if (audio.ctx && audio.ctx.state === "suspended") audio.ctx.resume();

    if (event.code === "KeyC" && mode === "race" && gameRunning) {
        const modes = ["tv", "chase", "hood", "cockpit"];
        setCameraMode(modes[(modes.indexOf(currentCameraMode) + 1) % modes.length]);
    }
});

window.addEventListener("keyup", event => { keys[event.code] = false; });

const isPressed = (...codes) => codes.some(code => keys[code]);

function setCameraMode(m) {
    currentCameraMode = m;
    cameraSelect.value = m;
    if (player) player.mesh.userData.helmet.forEach(h => { h.visible = m !== "cockpit"; });
}

cameraSelect.addEventListener("change", () => setCameraMode(cameraSelect.value));

function updateCamera(dt) {
    if (!player) return;

    const car = player.mesh;
    const fx = Math.sin(player.heading);
    const fz = Math.cos(player.heading);

    if (currentCameraMode === "hood" || currentCameraMode === "cockpit") {
        const ahead = currentCameraMode === "hood" ? 1.5 : 0.45;
        const height = currentCameraMode === "hood" ? 0.8 : 0.98;
        camera.position.set(car.position.x + fx * ahead, car.position.y + height, car.position.z + fz * ahead);
        camera.lookAt(camera.position.x + fx * 20, camera.position.y - 0.2, camera.position.z + fz * 20);
        return;
    }

    let desired;
    let rate;

    if (currentCameraMode === "chase") {
        desired = new THREE.Vector3(car.position.x - fx * 10, 5.5, car.position.z - fz * 10);
        rate = 9;
    } else {
        const i = player.idx;
        desired = new THREE.Vector3(
            car.position.x + nx[i] * 21 - fx * 9,
            20,
            car.position.z + nz[i] * 21 - fz * 9
        );
        rate = 7;
    }

    camera.position.lerp(desired, 1 - Math.exp(-rate * dt));
    camera.lookAt(car.position.x + fx * (currentCameraMode === "tv" ? 2 : 6), 0.6, car.position.z + fz * (currentCameraMode === "tv" ? 2 : 6));
}

// =====================================================
// PHYSICS
// =====================================================

const maxSteerAt = v => MAX_STEER / (1 + (v / STEER_REF) ** 2);

function updatePlayer(r, dt) {
    const dmg = damaged ? DAMAGE_FACTOR : 1;
    const vmax = MAX_SPEED * dmg;

    // After the chequered flag the car just coasts and brakes gently
    const canDrive = !r.finished;
    const accelerating = canDrive && isPressed("KeyW", "ArrowUp");
    const braking = isPressed("KeyS", "ArrowDown") || !canDrive;
    r.throttle = accelerating ? 1 : 0;
    const left = canDrive && isPressed("KeyA", "ArrowLeft");
    const right = canDrive && isPressed("KeyD", "ArrowRight");

    if (accelerating) {
        r.speed += ACCELERATION * dmg * (1 - 0.85 * r.speed / MAX_SPEED) * dt;
    } else {
        r.speed -= (DRAG + 0.0015 * r.speed * r.speed) * dt;
    }

    if (braking) r.speed -= (canDrive ? BRAKING : 20) * dt;

    // Run-off area / grass slows you down, but never stops you dead
    if (Math.abs(r.lat) > OFFTRACK_LIMIT) r.speed -= 24 * dt;

    if (r.speed > vmax) r.speed = Math.max(vmax, r.speed - 30 * dt);
    r.speed = Math.max(0, r.speed);

    const input = (left ? 1 : 0) - (right ? 1 : 0);
    r.steer = THREE.MathUtils.lerp(r.steer, input * maxSteerAt(r.speed), 1 - Math.exp(-8 * dt));
    r.heading += (r.speed / WHEELBASE) * Math.tan(r.steer) * dt;

    r.mesh.position.x += Math.sin(r.heading) * r.speed * dt;
    r.mesh.position.z += Math.cos(r.heading) * r.speed * dt;
}

function updateAI(r, dt) {
    if (raceTime < r.launchAt) return;

    const pos = r.mesh.position;

    // Target speed from the track profile, scaled by the driver's pace
    const look = Math.round((r.speed * 0.12) / DS);
    let target = speedProfile[(r.idx + look) % N] * r.pace;

    // Drift from the grid slot to a personal racing lane after the start
    let desiredLat = THREE.MathUtils.lerp(r.gridLat, r.laneBias, clamp((raceTime - 2.5) / 8, 0, 1));

    // Traffic: slow down behind a car ahead and move aside to overtake
    let blocker = null;
    let blockerGap = 16;
    for (const o of racers) {
        if (o === r) continue;
        const gap = (o.dist - r.dist) * trackLength;
        if (gap > 0 && gap < blockerGap && Math.abs(o.lat - r.lat) < 2.5) {
            blocker = o;
            blockerGap = gap;
        }
    }

    if (blocker) {
        target = Math.min(target, blocker.speed + Math.max(0, blockerGap - 6) * 0.6);
        if (raceTime > r.avoidUntil) {
            r.avoidSide = blocker.lat > 0 ? -1 : 1;
            r.avoidUntil = raceTime + 1.8;
        }
        if (blockerGap < 13 && r.speed > blocker.speed + 0.5) {
            desiredLat = blocker.lat + r.avoidSide * 2.8;
        }
    }

    desiredLat = clamp(desiredLat, -LANE_MAX, LANE_MAX);
    r.latTarget = THREE.MathUtils.lerp(r.latTarget, desiredLat, 1 - Math.exp(-2.2 * dt));

    // Pure-pursuit steering towards a point ahead on the racing lane
    const lookAhead = 7 + r.speed * 0.45;
    const ti = (r.idx + Math.round(lookAhead / DS)) % N;
    const targetX = px[ti] + nx[ti] * r.latTarget;
    const targetZ = pz[ti] + nz[ti] * r.latTarget;
    const desiredHeading = Math.atan2(targetX - pos.x, targetZ - pos.z);

    const lim = maxSteerAt(r.speed);
    const steerCmd = clamp(wrapAngle(desiredHeading - r.heading) * 2.5, -lim, lim);
    r.steer = THREE.MathUtils.lerp(r.steer, steerCmd, 1 - Math.exp(-8 * dt));
    r.heading += (r.speed / WHEELBASE) * Math.tan(r.steer) * dt;

    // Longitudinal control
    const dv = target - r.speed;
    r.throttle = dv > 0 ? 1 : 0.1;
    if (dv > 0) {
        r.speed += Math.min(dv * 3, AI_ACCEL * (1 - 0.85 * r.speed / MAX_SPEED)) * dt;
    } else {
        r.speed -= Math.min(-dv * 3, 50) * dt;
    }
    r.speed = Math.max(0, r.speed);

    pos.x += Math.sin(r.heading) * r.speed * dt;
    pos.z += Math.cos(r.heading) * r.speed * dt;
}

// Cars are 3 overlapping circles. Contacts push cars apart and exchange a bit of speed.
const CIRCLES = [-1.7, 0, 1.7];
const CIRCLE_RADIUS = 1.05;

function collideCars(a, b) {
    const pa = a.mesh.position;
    const pb = b.mesh.position;
    if ((pa.x - pb.x) ** 2 + (pa.z - pb.z) ** 2 > 49) return;

    const fax = Math.sin(a.heading), faz = Math.cos(a.heading);
    const fbx = Math.sin(b.heading), fbz = Math.cos(b.heading);

    let depth = 0, nxx = 0, nzz = 0;
    for (const oa of CIRCLES) {
        for (const ob of CIRCLES) {
            const dx = pa.x + fax * oa - (pb.x + fbx * ob);
            const dz = pa.z + faz * oa - (pb.z + fbz * ob);
            const d = Math.hypot(dx, dz);
            const pen = 2 * CIRCLE_RADIUS - d;
            if (pen > depth && d > 0.0001) {
                depth = pen;
                nxx = dx / d;
                nzz = dz / d;
            }
        }
    }
    if (depth <= 0) return;

    const push = depth * 0.5 + 0.01;
    pa.x += nxx * push; pa.z += nzz * push;
    pb.x -= nxx * push; pb.z -= nzz * push;

    const closing = (fax * a.speed - fbx * b.speed) * nxx + (faz * a.speed - fbz * b.speed) * nzz;
    if (closing < 0) {
        if ((a.isPlayer || b.isPlayer) && -closing > 2) sfxImpact(clamp(-closing / 15, 0.25, 1));
        const j = Math.min(-closing * 0.55, 6);
        a.speed = Math.max(0, a.speed + j * (nxx * fax + nzz * faz));
        b.speed = Math.max(0, b.speed - j * (nxx * fbx + nzz * fbz));
    }
}

// Barriers: slide along them, lose some speed on impact but never stop dead
function applyBounds(r, dt) {
    const pos = r.mesh.position;
    const q = trackQuery(pos, r.idx);
    const i = q.idx;
    const side = Math.sign(q.lateral) || 1;

    r.wallCd = Math.max(0, r.wallCd - dt);

    if (Math.abs(q.lateral) > WALL_LIMIT) {
        const excess = Math.abs(q.lateral) - WALL_LIMIT;
        pos.x -= nx[i] * side * excess;
        pos.z -= nz[i] * side * excess;

        const latVel = Math.sin(r.heading) * nx[i] + Math.cos(r.heading) * nz[i];
        if (latVel * side > 0.05) {
            if (r.wallCd === 0) {
                r.speed *= 1 - 0.3 * Math.min(1, Math.abs(latVel) * 1.6);
                r.wallCd = 0.25;
                if (r.isPlayer) sfxImpact(clamp(Math.abs(latVel) * 1.2, 0.3, 1));
            }
            const th = wrapAngle(r.heading - Math.atan2(tx[i], tz[i]));
            r.heading -= th * Math.min(1, 5 * dt);
        }
        r.speed = Math.max(0, r.speed - 4 * dt);
    }
}

// Unwrapped distance along the track (in laps): negative on the grid, 1.0 after lap 1, ...
function updateProgress(r) {
    const q = trackQuery(r.mesh.position, r.idx);
    r.idx = q.idx;
    r.lat = q.lateral;

    let delta = q.fine - r.fineLast;
    if (delta > N / 2) delta -= N;
    if (delta < -N / 2) delta += N;
    r.dist += delta / N;
    r.fineLast = q.fine;

    const lapsDone = Math.floor(r.dist);
    if (lapsDone > r.lapsDone) {
        r.lapsDone = lapsDone;

        if (lapsDone >= TOTAL_LAPS && !r.finished) {
            r.finished = true;
            r.finishPlace = ++finishCounter;
            if (r.isPlayer) onPlayerFinished();
        } else if (r.isPlayer && !r.finished) {
            startQuiz(lapsDone);
        }
    }
}

function updateRace(dt) {
    raceTime += dt;

    for (const r of racers) {
        if (r.isPlayer) updatePlayer(r, dt);
        else updateAI(r, dt);
    }

    for (let i = 0; i < racers.length; i++) {
        for (let j = i + 1; j < racers.length; j++) collideCars(racers[i], racers[j]);
    }

    for (const r of racers) {
        applyBounds(r, dt);
        r.mesh.rotation.y = r.heading;
        r.mesh.position.y = 0.08;
        animateWheels(r.mesh, r.speed, r.steer, dt);
        updateProgress(r);
    }

    if (player.finished) {
        finishCountdown -= dt;
        if (finishCountdown <= 0) startPodium();
    }
}

// =====================================================
// STANDINGS AND TV-STYLE TIMING TOWER
// =====================================================

function getStandings() {
    return racers.slice().sort((a, b) => {
        if (a.finished && b.finished) return a.finishPlace - b.finishPlace;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.dist - a.dist;
    });
}

const LB_ROW = 24;

function buildLeaderboard() {
    lbList.innerHTML = "";
    racers.forEach(r => {
        const row = document.createElement("div");
        row.className = "lb-row" + (r.isPlayer ? " me" : "");
        row.innerHTML = `
            <span class="lb-pos"></span>
            <span class="lb-bar" style="background:${hex(r.driver.color)}"></span>
            <span class="lb-code">${r.driver.code}</span>
            <span class="lb-gap"></span>
        `;
        row.style.transform = "translateY(0px)";
        lbList.appendChild(row);
        r.row = row;
    });
}

function updateLeaderboard() {
    const standings = getStandings();

    standings.forEach((r, i) => {
        r.row.style.transform = `translateY(${i * LB_ROW}px)`;
        r.row.children[0].textContent = i + 1;

        let gap = "";
        if (r.finished) {
            gap = "FIN";
        } else if (i === 0) {
            gap = "LEADER";
        } else {
            const ahead = standings[i - 1];
            const diff = ahead.dist - r.dist;
            gap = diff >= 1
                ? `+${Math.floor(diff)} LAP`
                : `+${((diff * trackLength) / Math.max(r.speed, 40)).toFixed(1)}`;
        }
        r.row.children[3].textContent = gap;
    });

    const place = standings.indexOf(player) + 1;
    positionDisplay.textContent = `${place} / ${TOTAL_DRIVERS}`;

    const lap = clamp(Math.floor(Math.max(player.dist, 0)) + 1, 1, TOTAL_LAPS);
    lapDisplay.textContent = `${lap} / ${TOTAL_LAPS}`;
    lbLap.textContent = `LAP ${lap}/${TOTAL_LAPS}`;
}

// =====================================================
// DAMAGE SMOKE
// =====================================================

const smokeTexture = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, "rgba(70,70,70,0.9)");
    grad.addColorStop(1, "rgba(70,70,70,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
})();

const smokePuffs = [];
for (let i = 0; i < 14; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTexture, transparent: true, depthWrite: false }));
    sprite.visible = false;
    sprite.userData.life = 0;
    scene.add(sprite);
    smokePuffs.push(sprite);
}
let smokeTimer = 0;

function updateSmoke(dt) {
    smokeTimer -= dt;

    if (damaged && gameRunning && player && smokeTimer <= 0) {
        const puff = smokePuffs.find(p => p.userData.life <= 0);
        if (puff) {
            const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
            puff.position.set(
                player.mesh.position.x - fx * 1.6 + (Math.random() - 0.5) * 0.4,
                0.8,
                player.mesh.position.z - fz * 1.6 + (Math.random() - 0.5) * 0.4
            );
            puff.userData.life = 1;
            smokeTimer = 0.07;
        }
    }

    for (const p of smokePuffs) {
        if (p.userData.life > 0) {
            p.userData.life -= dt;
            p.visible = p.userData.life > 0;
            p.position.y += 2.2 * dt;
            p.scale.setScalar(1.2 + (1 - p.userData.life) * 3);
            p.material.opacity = Math.max(0, p.userData.life) * 0.7;
        }
    }
}

function setDamaged(value) {
    damaged = value;
    damageIndicator.classList.toggle("hidden", !value);
}

// =====================================================
// PHYSICS QUIZ — 3 QUESTIONS AFTER LAPS 1 AND 2
// =====================================================

const questions = [
    { topic: "FREE FALL", question: "A ball is dropped from a height of 20 m. Approximately how long does it take to reach the ground? Use g = 9.8 m/s².", answers: ["1.0 s", "2.0 s", "3.5 s", "4.5 s"], correct: 1, explanation: "Using h = ½gt², t = √(2h/g) ≈ 2.02 s." },
    { topic: "FREE FALL", question: "An object is thrown vertically upward. What is its velocity at the highest point?", answers: ["9.8 m/s", "Zero", "19.6 m/s", "It remains constant"], correct: 1, explanation: "At the highest point the instantaneous vertical velocity is zero." },
    { topic: "FREE FALL", question: "What is the approximate acceleration due to gravity near Earth's surface?", answers: ["4.9 m/s²", "9.8 m/s²", "15 m/s²", "20 m/s²"], correct: 1, explanation: "Near Earth's surface, g ≈ 9.8 m/s²." },
    { topic: "FREE FALL", question: "An object is dropped from rest. What is its speed after 3 s? (g = 9.8 m/s², ignore air resistance)", answers: ["9.8 m/s", "19.6 m/s", "29.4 m/s", "44.1 m/s"], correct: 2, explanation: "v = g·t = 9.8 × 3 = 29.4 m/s." },
    { topic: "FREE FALL", question: "In a vacuum, a hammer and a feather are dropped from the same height. Which one lands first?", answers: ["The hammer", "The feather", "They land together", "It depends on the colour"], correct: 2, explanation: "Without air resistance, every object falls with the same acceleration g." },
    { topic: "FREE FALL", question: "How far does an object fall from rest in 2 s? (g = 9.8 m/s²)", answers: ["9.8 m", "19.6 m", "39.2 m", "4.9 m"], correct: 1, explanation: "h = ½gt² = ½ × 9.8 × 4 = 19.6 m." },
    { topic: "FREE FALL", question: "A ball thrown straight up is at its highest point. What is its acceleration there?", answers: ["Zero", "9.8 m/s² upward", "9.8 m/s² downward", "19.6 m/s² downward"], correct: 2, explanation: "Gravity keeps acting: the acceleration is 9.8 m/s² downward at every point of the flight." },
    { topic: "PROJECTILE MOTION", question: "A ball is launched horizontally. What happens to its horizontal velocity if air resistance is ignored?", answers: ["It increases", "It decreases", "It remains constant", "It becomes zero"], correct: 2, explanation: "With no horizontal acceleration, horizontal velocity stays constant." },
    { topic: "PROJECTILE MOTION", question: "Which force causes a projectile to follow a curved path?", answers: ["Friction only", "Gravity", "Magnetism", "Air pressure only"], correct: 1, explanation: "Gravity produces the downward vertical acceleration." },
    { topic: "PROJECTILE MOTION", question: "In ideal projectile motion, which component of velocity changes because of gravity?", answers: ["Horizontal", "Vertical", "Both equally", "Neither"], correct: 1, explanation: "Gravity acts vertically, changing only the vertical velocity." },
    { topic: "PROJECTILE MOTION", question: "Ignoring air resistance, which launch angle gives the maximum range on level ground?", answers: ["30°", "45°", "60°", "90°"], correct: 1, explanation: "Range = v²·sin(2θ)/g is maximum when 2θ = 90°, so θ = 45°." },
    { topic: "PROJECTILE MOTION", question: "A ball rolls off a 45 m cliff horizontally. About how long until it hits the ground? (g = 9.8 m/s²)", answers: ["1.5 s", "3.0 s", "4.5 s", "9.0 s"], correct: 1, explanation: "t = √(2h/g) = √(2·45/9.8) ≈ 3.0 s." },
    { topic: "PROJECTILE MOTION", question: "One ball is dropped and another is launched horizontally from the same height at the same instant. Which lands first?", answers: ["The dropped ball", "The launched ball", "They land at the same time", "Cannot be determined"], correct: 2, explanation: "Vertical motion is independent of horizontal motion, so both fall for the same time." },
    { topic: "PROJECTILE MOTION", question: "At the top of a projectile's trajectory, which statement is true (no air resistance)?", answers: ["Vertical velocity is zero", "Horizontal velocity is zero", "Total velocity is zero", "Acceleration is zero"], correct: 0, explanation: "At the peak the vertical velocity is zero, but horizontal velocity is unchanged and gravity still acts." },
    { topic: "PROJECTILE MOTION", question: "Two identical projectiles are launched with the same speed at 30° and 60°. How do their ranges compare?", answers: ["30° goes farther", "60° goes farther", "The ranges are equal", "Cannot be determined"], correct: 2, explanation: "Complementary angles (30° and 60°) give the same range because sin(60°) = sin(120°)." }
];

let quiz = null;
const usedQuestions = new Set();

function startQuiz(lapNumber) {
    gameRunning = false;
    quizActive = true;
    Object.keys(keys).forEach(k => { keys[k] = false; });

    let pool = questions.map((_, i) => i).filter(i => !usedQuestions.has(i));
    if (pool.length < 3) {
        usedQuestions.clear();
        pool = questions.map((_, i) => i);
    }
    const picked = shuffle(pool).slice(0, 3);
    picked.forEach(i => usedQuestions.add(i));

    quiz = { lap: lapNumber, list: picked.map(i => questions[i]), index: 0, correct: 0, locked: false };

    quizTitle.textContent = `END OF LAP ${lapNumber}!`;
    showScreen(quizScreen);
    renderQuestion();
}

function renderQuestion() {
    const q = quiz.list[quiz.index];
    quiz.locked = false;

    questionTopic.textContent = q.topic;
    quizProgress.textContent = `QUESTION ${quiz.index + 1} / 3`;
    questionText.textContent = q.question;
    feedback.textContent = "";
    answersContainer.innerHTML = "";

    const options = shuffle(q.answers.map((text, i) => ({ text, ok: i === q.correct })));

    options.forEach((option, i) => {
        const button = document.createElement("button");
        button.className = "answer-button";
        button.textContent = `${String.fromCharCode(65 + i)}. ${option.text}`;
        button.addEventListener("click", () => answerQuestion(button, option, options));
        answersContainer.appendChild(button);
    });
}

function answerQuestion(button, option, options) {
    if (quiz.locked) return;
    quiz.locked = true;

    const q = quiz.list[quiz.index];
    const buttons = [...answersContainer.querySelectorAll("button")];

    buttons.forEach((b, i) => {
        b.disabled = true;
        if (options[i].ok) b.classList.add("correct");
    });

    if (option.ok) {
        score += 100;
        correctAnswers++;
        quiz.correct++;
        feedback.style.color = "#4be08c";
        feedback.textContent = "CORRECT! +100 POINTS. " + q.explanation;
        sfxGood();
    } else {
        button.classList.add("wrong");
        feedback.style.color = "#ff6873";
        feedback.textContent = "INCORRECT. " + q.explanation;
        sfxBad();
    }

    setTimeout(() => {
        quiz.index++;
        if (quiz.index < 3) renderQuestion();
        else finishQuiz();
    }, 2200);
}

function finishQuiz() {
    const c = quiz.correct;
    let message;
    let color = "#4be08c";

    if (!damaged) {
        if (c === 3) {
            message = "PERFECT ROUND! Your car stays at full speed.";
        } else {
            setDamaged(true);
            message = `${c}/3 correct. YOUR CAR IS DAMAGED — it is 30% slower. Get 2 of 3 right next time to repair it.`;
            color = "#ff6873";
        }
    } else if (c >= 2) {
        setDamaged(false);
        message = `${c}/3 correct. REPAIRS COMPLETE — your car is back to full speed!`;
    } else {
        message = `${c}/3 correct. Damage not repaired. You need at least 2 of 3 to fix the car.`;
        color = "#ff6873";
    }

    quizProgress.textContent = "ROUND COMPLETE";
    if (color === "#4be08c") sfxFanfare(); else sfxBad();
    questionText.textContent = message;
    answersContainer.innerHTML = "";
    feedback.style.color = color;
    feedback.textContent = `Score: ${score} points`;

    setTimeout(() => {
        quizActive = false;
        showScreen(raceScreen);
        raceMessage.textContent = damaged ? "CAR DAMAGED — ANSWER BETTER NEXT LAP" : `LAP ${quiz.lap} COMPLETE — KEEP PUSHING!`;
        gameRunning = true;
    }, 3000);
}

// =====================================================
// COUNTDOWN AND TIMER
// =====================================================

function beginCountdown() {
    gameRunning = false;
    let count = 3;

    countdownElement.classList.remove("hidden");
    countdownElement.textContent = count;
    sfxTone(440, 0.2, "square", 0.12);

    const interval = setInterval(() => {
        count--;
        if (count > 0) {
            countdownElement.textContent = count;
            sfxTone(440, 0.2, "square", 0.12);
        } else if (count === 0) {
            countdownElement.textContent = "GO!";
            sfxTone(880, 0.6, "square", 0.14);
            gameRunning = true;
            raceMessage.textContent = "RACE STARTED!";
        } else {
            clearInterval(interval);
            countdownElement.classList.add("hidden");
        }
    }, 1000);
}

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remaining = Math.floor(seconds % 60);
    return String(minutes).padStart(2, "0") + ":" + String(remaining).padStart(2, "0");
}

// =====================================================
// FINISH, 3D PODIUM AND RESULTS
// =====================================================

function onPlayerFinished() {
    finishCountdown = 2.5;
    countdownElement.textContent = "FINISH!";
    countdownElement.classList.remove("hidden");
    raceMessage.textContent = "CHEQUERED FLAG!";
    sfxFanfare();
}

const PODIUM_POS = new THREE.Vector3(330, 0, 330);
let podium = null;

const easeOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);

function startPodium() {
    mode = "podium";
    gameRunning = false;
    finishCountdown = Infinity;
    countdownElement.classList.add("hidden");

    const standings = getStandings();
    const place = standings.indexOf(player) + 1;
    const top3 = standings.slice(0, 3);

    racers.forEach(r => { r.mesh.visible = false; });
    smokePuffs.forEach(p => { p.visible = false; p.userData.life = 0; });

    buildPodium(top3);
    sfxCrowd();

    $("final-position").textContent = ordinal(place);
    $("final-score").textContent = `${score} POINTS (${correctAnswers} CORRECT)`;
    $("podium-summary").textContent = top3.map((r, i) => `${i + 1}. ${r.driver.code}`).join("   ·   ");

    raceScreen.classList.add("podium-active");
    resultsScreen.classList.add("over-podium");
    resultsScreen.classList.remove("hidden");
}

function buildPodium(top3) {
    removePodium();

    const group = new THREE.Group();
    group.position.copy(PODIUM_POS);
    scene.add(group);

    const slots = [
        { place: 1, x: 0, h: 2.8, delay: 1.4, color: 0xffd24a },
        { place: 2, x: -4.8, h: 2.0, delay: 0.8, color: 0xcfd6de },
        { place: 3, x: 4.8, h: 1.4, delay: 0.2, color: 0xcd7f32 }
    ];

    const items = slots.map(s => {
        const racer = top3[s.place - 1];

        const geo = new THREE.BoxGeometry(4.2, s.h, 4.2);
        geo.translate(0, s.h / 2, 0);
        const box = new THREE.Mesh(geo, material(0x263140, 0.55, 0.25));
        box.position.x = s.x;
        box.scale.y = 0.001;
        box.castShadow = true;
        box.receiveShadow = true;
        group.add(box);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 4.4), material(s.color, 0.35, 0.6));
        cap.position.set(s.x, 0, 0);
        group.add(cap);

        const num = new THREE.Mesh(
            new THREE.PlaneGeometry(2, 2),
            new THREE.MeshBasicMaterial({ map: labelTexture(String(s.place), hex(s.color), null, 256, 256, 200), transparent: true })
        );
        num.position.set(s.x, Math.min(s.h * 0.55, 1.2), 2.12);
        num.visible = false;
        group.add(num);

        const car = createCar(racer.driver);
        car.rotation.y = s.x < 0 ? 0.35 : s.x > 0 ? -0.35 : 0;
        car.position.set(s.x, s.h + 30, 0);
        car.visible = false;
        group.add(car);

        const tag = makeTextSprite(
            `${s.place}. ${racer.driver.code}${racer.isPlayer ? " (YOU)" : ""}`,
            "#ffffff", "rgba(10,16,26,0.88)", 5.6, 1.4
        );
        tag.visible = false;
        group.add(tag);

        return { ...s, box, cap, num, car, tag };
    });

    // Confetti
    const COUNT = 260;
    const positions = new Float32Array(COUNT * 3);
    const colors = new Float32Array(COUNT * 3);
    const speeds = new Float32Array(COUNT);
    const palette = [0xffd43b, 0xed2939, 0x4be08c, 0x4aa8ff, 0xffffff, 0xff8000].map(c => new THREE.Color(c));

    for (let i = 0; i < COUNT; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 24;
        positions[i * 3 + 1] = Math.random() * 22;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 16;
        speeds[i] = 3 + Math.random() * 3;
        const c = palette[i % palette.length];
        colors.set([c.r, c.g, c.b], i * 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const confetti = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.4, vertexColors: true }));
    confetti.visible = false;
    confetti.frustumCulled = false;
    group.add(confetti);

    // Move the sun (and its shadow frustum) over the podium
    sunlight.position.copy(PODIUM_POS).add(SUN_OFFSET);
    sunlight.target.position.copy(PODIUM_POS);

    podium = { group, items, confetti, positions, speeds, t: 0 };
}

function updatePodium(dt) {
    if (!podium) return;
    podium.t += dt;
    const t = podium.t;

    for (const it of podium.items) {
        const rise = easeOut((t - it.delay) / 0.9);
        it.box.scale.y = Math.max(rise, 0.001);
        it.cap.position.y = it.h * rise + 0.08;
        it.num.visible = rise > 0.6;

        const drop = easeOut((t - it.delay - 0.7) / 0.9);
        it.car.visible = t > it.delay + 0.6;
        it.car.position.y = it.h * rise + 0.16 + (1 - drop) * 28;
        it.tag.visible = drop > 0.95;
        it.tag.position.set(it.x, it.h + 2.7, 0);
    }

    // Confetti
    if (t > 2.4) {
        podium.confetti.visible = true;
        const pos = podium.positions;
        for (let i = 0; i < pos.length / 3; i++) {
            pos[i * 3 + 1] -= podium.speeds[i] * dt;
            pos[i * 3] += Math.sin(t * 2 + i) * 0.8 * dt;
            if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 22;
        }
        podium.confetti.geometry.attributes.position.needsUpdate = true;
    }

    // Slow cinematic camera
    const angle = Math.sin(t * 0.28) * 0.75;
    camera.position.set(
        PODIUM_POS.x + Math.sin(angle) * 21,
        6 + Math.sin(t * 0.4) * 1.2,
        PODIUM_POS.z + Math.cos(angle) * 21
    );
    camera.lookAt(PODIUM_POS.x, 2.4, PODIUM_POS.z);
}

function removePodium() {
    if (podium) {
        scene.remove(podium.group);
        podium = null;
    }
    sunlight.position.copy(SUN_OFFSET);
    sunlight.target.position.set(0, 0, 0);
}

restartButton.addEventListener("click", () => {
    removePodium();
    raceScreen.classList.remove("podium-active");
    resultsScreen.classList.remove("over-podium");
    mode = "menu";
    showScreen(selectionScreen);
    renderDriverSelection();
});

menuButton.addEventListener("click", () => {
    gameRunning = false;
    removePodium();
    raceScreen.classList.remove("podium-active");
    resultsScreen.classList.remove("over-podium");
    mode = "menu";
    showScreen(menuScreen);
});

// =====================================================
// RESET RACE
// =====================================================

function resetRace() {
    removePodium();
    raceScreen.classList.remove("podium-active");
    resultsScreen.classList.remove("over-podium");

    raceTime = 0;
    score = 0;
    correctAnswers = 0;
    finishCounter = 0;
    finishCountdown = Infinity;
    usedQuestions.clear();
    setDamaged(false);
    smokePuffs.forEach(p => { p.visible = false; p.userData.life = 0; });

    createRace();
    buildLeaderboard();
    updateLeaderboard();

    speedDisplay.textContent = "0";
    timerDisplay.textContent = "00:00";

    const startSlot = getStandings().indexOf(player) + 1;
    raceMessage.textContent = `GET READY! YOU START P${startSlot}`;

    gameRunning = false;
    mode = "race";

    setCameraMode("tv");
    camera.position.set(player.mesh.position.x, 35, player.mesh.position.z - 35);
    updateCamera(100);
    countdownElement.classList.add("hidden");
}

// =====================================================
// AUDIO — SYNTHESISED V10 ENGINES + SOUND EFFECTS (Web Audio, no files needed)
// =====================================================

const audio = {
    ctx: null, master: null, curve: null, noise: null,
    player: null, voices: [], wind: null,
    ready: false, muted: false, assignTimer: 0, lastImpact: 0
};

const GEAR_TOPS = [26, 38, 50, 61, 71, 79, MAX_SPEED];   // top speed of each of the 7 gears (m/s)
const MAX_RPM = 18000;
const IDLE_RPM = 4500;
const V10_FIRINGS_PER_REV = 5;     // 10 cylinders, 4-stroke -> 5 firing events per crank revolution
const SPEED_OF_SOUND = 343;
const camDir = new THREE.Vector3();

const soundButton = $("sound-button");

function initAudio() {
    if (audio.ctx) {
        if (audio.ctx.state === "suspended") audio.ctx.resume();
        return;
    }

    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    const ctx = new AC();
    audio.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.ratio.value = 5;
    compressor.connect(ctx.destination);

    audio.master = ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.85;
    audio.master.connect(compressor);

    // 2 seconds of white noise, reused by the rasp, crackle, wind and effects
    const length = ctx.sampleRate * 2;
    audio.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = audio.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    // Soft-clipping curve gives the engine its aggressive harmonics
    audio.curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) audio.curve[i] = Math.tanh((i / 512 - 1) * 2.6);

    audio.player = createEngineVoice(false);
    for (let i = 0; i < 4; i++) audio.voices.push(createEngineVoice(true));
    audio.wind = createWindVoice();

    audio.ready = true;
}

function setMuted(muted) {
    audio.muted = muted;
    soundButton.textContent = muted ? "SOUND OFF" : "SOUND ON";
    if (audio.ready) audio.master.gain.setTargetAtTime(muted ? 0 : 0.85, audio.ctx.currentTime, 0.05);
}

soundButton.addEventListener("click", () => {
    initAudio();
    setMuted(!audio.muted);
    soundButton.blur();
});

window.addEventListener("pointerdown", initAudio);

function noiseSource() {
    const source = audio.ctx.createBufferSource();
    source.buffer = audio.noise;
    source.loop = true;
    source.start(0, Math.random() * 1.5);
    return source;
}

function createEngineVoice(spatial) {
    const ctx = audio.ctx;

    const out = ctx.createGain();
    out.gain.value = 0;

    let panner = null;
    if (spatial) {
        panner = ctx.createPanner();
        panner.panningModel = "equalpower";
        panner.distanceModel = "inverse";
        panner.refDistance = 14;
        panner.rolloffFactor = 1.5;
        panner.maxDistance = 500;
        out.connect(panner);
        panner.connect(audio.master);
    } else {
        out.connect(audio.master);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 1.4;

    const shaper = ctx.createWaveShaper();
    shaper.curve = audio.curve;
    shaper.oversample = "2x";

    const mix = ctx.createGain();
    mix.gain.value = 0.55;
    mix.connect(shaper);
    shaper.connect(filter);
    filter.connect(out);

    // Stack of oscillators locked to the firing frequency: fundamental, slightly detuned copy
    // (gives the "growl"), sub-octave body and brighter upper harmonics.
    const layers = [
        { type: "sawtooth", mult: 1, gain: 0.5 },
        { type: "sawtooth", mult: 1.007, gain: 0.4 },
        { type: "square", mult: 0.5, gain: 0.3 },
        { type: "sawtooth", mult: 2, gain: 0.22 },
        { type: "triangle", mult: 3, gain: 0.12 }
    ].map(l => {
        const osc = ctx.createOscillator();
        osc.type = l.type;
        osc.frequency.value = 300;
        const g = ctx.createGain();
        g.gain.value = l.gain;
        osc.connect(g);
        g.connect(mix);
        osc.start();
        return { osc, mult: l.mult };
    });

    // Exhaust rasp (continuous noise)
    const raspFilter = ctx.createBiquadFilter();
    raspFilter.type = "bandpass";
    raspFilter.Q.value = 0.7;
    const raspGain = ctx.createGain();
    raspGain.gain.value = 0;
    noiseSource().connect(raspFilter);
    raspFilter.connect(raspGain);
    raspGain.connect(out);

    // Overrun crackle / gear-shift pops (short noise bursts)
    const crackleFilter = ctx.createBiquadFilter();
    crackleFilter.type = "bandpass";
    crackleFilter.frequency.value = 1500;
    crackleFilter.Q.value = 0.6;
    const crackleGain = ctx.createGain();
    crackleGain.gain.value = 0;
    noiseSource().connect(crackleFilter);
    crackleFilter.connect(crackleGain);
    crackleGain.connect(out);

    return {
        out, panner, filter, layers, raspFilter, raspGain, crackleGain,
        rpm: IDLE_RPM, gear: 0, th: 0, shiftUntil: 0, racer: null
    };
}

function createWindVoice() {
    const ctx = audio.ctx;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 600;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    noiseSource().connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(audio.master);

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 140;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0;
    noiseSource().connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(audio.master);

    return { windFilter, windGain, rumbleGain };
}

function updateEngineVoice(v, speed, throttle, volume, doppler, rough, dt) {
    const now = audio.ctx.currentTime;

    // 7-speed gearbox with hysteresis: RPM climbs to 18,000, drops on each upshift
    let shifted = false;
    while (v.gear < GEAR_TOPS.length - 1 && speed > GEAR_TOPS[v.gear]) { v.gear++; shifted = true; }
    while (v.gear > 0 && speed < GEAR_TOPS[v.gear - 1] * 0.9) v.gear--;
    if (shifted) v.shiftUntil = now + 0.09;

    let target = clamp(MAX_RPM * speed / GEAR_TOPS[v.gear], IDLE_RPM, MAX_RPM);
    if (speed < 12 && throttle > 0.5) target = Math.max(target, 11500);   // launch / revving on the grid

    v.rpm += (target - v.rpm) * (1 - Math.exp(-14 * dt));
    v.th += (throttle - v.th) * (1 - Math.exp(-10 * dt));

    const f = (v.rpm / 60) * V10_FIRINGS_PER_REV * doppler;
    const jitter = rough ? 0.03 : 0.004;
    for (const layer of v.layers) {
        layer.osc.frequency.setTargetAtTime(f * layer.mult * (1 + (Math.random() - 0.5) * jitter), now, 0.02);
    }

    v.filter.frequency.setTargetAtTime(clamp(f * 2.4 + 500, 700, 9500) * (0.55 + 0.45 * v.th), now, 0.04);

    let load = 0.4 + 0.6 * v.th;
    if (now < v.shiftUntil) load *= 0.25;                       // brief torque cut on upshift
    if (rough) load *= 0.75 + 0.25 * Math.sin(now * 45);        // damaged engine stutters
    v.out.gain.setTargetAtTime(volume * load, now, 0.03);

    v.raspFilter.frequency.setTargetAtTime(clamp(f * 1.5, 800, 5000), now, 0.05);
    v.raspGain.gain.setTargetAtTime(0.05 + 0.14 * v.th, now, 0.05);

    const lifting = throttle < 0.2 && v.rpm > 9000 && speed > 15;
    if (shifted || (lifting && Math.random() < 6 * dt)) {
        v.crackleGain.gain.cancelScheduledValues(now);
        v.crackleGain.gain.setValueAtTime(shifted ? 0.5 : 1.0, now);
        v.crackleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    }
}

function setPannerPosition(panner, x, y, z) {
    if (panner.positionX) {
        panner.positionX.value = x;
        panner.positionY.value = y;
        panner.positionZ.value = z;
    } else {
        panner.setPosition(x, y, z);
    }
}

function updateAudio(dt) {
    if (!audio.ready) return;

    const ctx = audio.ctx;
    const now = ctx.currentTime;

    // Listener follows the camera
    const L = ctx.listener;
    camera.getWorldDirection(camDir);
    if (L.positionX) {
        L.positionX.value = camera.position.x;
        L.positionY.value = camera.position.y;
        L.positionZ.value = camera.position.z;
        L.forwardX.value = camDir.x; L.forwardY.value = camDir.y; L.forwardZ.value = camDir.z;
        L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
        L.setPosition(camera.position.x, camera.position.y, camera.position.z);
        L.setOrientation(camDir.x, camDir.y, camDir.z, 0, 1, 0);
    }

    const active = mode === "race" && player && !quizActive;

    if (!active) {
        audio.player.out.gain.setTargetAtTime(0, now, 0.1);
        audio.voices.forEach(v => v.out.gain.setTargetAtTime(0, now, 0.1));
        audio.wind.windGain.gain.setTargetAtTime(0, now, 0.1);
        audio.wind.rumbleGain.gain.setTargetAtTime(0, now, 0.1);
        return;
    }

    const cam = currentCameraMode;
    const playerVolume = { tv: 0.5, chase: 0.65, hood: 0.9, cockpit: 1 }[cam];
    const windVolume = { tv: 0.25, chase: 0.5, hood: 1, cockpit: 1.2 }[cam];

    // Your own V10 (you can rev it on the grid during the countdown)
    const throttle = !player.finished && isPressed("KeyW", "ArrowUp") ? 1 : 0;
    updateEngineVoice(audio.player, player.speed, throttle, playerVolume, 1, damaged, dt);

    // The four nearest rivals are positional (stereo, distance, Doppler)
    audio.assignTimer -= dt;
    if (audio.assignTimer <= 0) {
        audio.assignTimer = 0.3;
        const nearest = racers
            .filter(r => !r.isPlayer)
            .map(r => ({
                r,
                d: (r.mesh.position.x - camera.position.x) ** 2 + (r.mesh.position.z - camera.position.z) ** 2
            }))
            .sort((a, b) => a.d - b.d)
            .slice(0, audio.voices.length);
        audio.voices.forEach((v, i) => { v.racer = nearest[i] ? nearest[i].r : null; });
    }

    const pvx = Math.sin(player.heading) * player.speed;
    const pvz = Math.cos(player.heading) * player.speed;

    audio.voices.forEach(v => {
        const r = v.racer;
        if (!r) return;

        const p = r.mesh.position;
        setPannerPosition(v.panner, p.x, 1, p.z);

        const dx = camera.position.x - p.x;
        const dz = camera.position.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        const closing = ((Math.sin(r.heading) * r.speed - pvx) * dx + (Math.cos(r.heading) * r.speed - pvz) * dz) / d;
        const doppler = clamp(SPEED_OF_SOUND / (SPEED_OF_SOUND - closing), 0.88, 1.14);

        updateEngineVoice(v, r.speed, r.throttle, cam === "cockpit" ? 0.5 : 0.7, doppler, false, dt);
    });

    // Wind and kerb/grass rumble
    const ratio = player.speed / MAX_SPEED;
    audio.wind.windGain.gain.setTargetAtTime(ratio * ratio * 0.35 * windVolume, now, 0.08);
    audio.wind.windFilter.frequency.setTargetAtTime(300 + player.speed * 12, now, 0.1);
    const rough = Math.abs(player.lat) > ROAD_WIDTH / 2 - 0.2 ? Math.min(1, player.speed / 40) * 0.5 : 0;
    audio.wind.rumbleGain.gain.setTargetAtTime(rough, now, 0.05);
}

// ---------- Sound effects ----------

function sfxTone(freq, duration, type = "sine", volume = 0.2, slideTo = null) {
    if (!audio.ready) return;
    const ctx = audio.ctx;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
}

function sfxNoise(duration, freq, volume, type = "bandpass", attack = 0.01) {
    if (!audio.ready) return;
    const ctx = audio.ctx;
    const t = ctx.currentTime;

    const source = ctx.createBufferSource();
    source.buffer = audio.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audio.master);
    source.start(t, Math.random() * 1.5);
    source.stop(t + duration + 0.05);
}

function sfxImpact(strength = 1) {
    if (!audio.ready) return;
    const now = audio.ctx.currentTime;
    if (now - audio.lastImpact < 0.15) return;
    audio.lastImpact = now;
    sfxNoise(0.3, 900, 0.7 * strength, "lowpass");
    sfxTone(95, 0.3, "sine", 0.6 * strength, 40);
}

function sfxGood() {
    sfxTone(660, 0.14, "sine", 0.2);
    setTimeout(() => sfxTone(880, 0.22, "sine", 0.2), 120);
}

function sfxBad() {
    sfxTone(180, 0.4, "sawtooth", 0.16, 90);
}

function sfxFanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => sfxTone(f, 0.28, "triangle", 0.2), i * 130));
}

function sfxCrowd() {
    sfxNoise(5, 900, 0.35, "bandpass", 1.2);
    sfxNoise(5, 2200, 0.12, "bandpass", 1.5);
}

// =====================================================
// MAIN LOOP
// =====================================================

function animate(time = 0) {
    requestAnimationFrame(animate);

    const dt = Math.min((time - lastTime) / 1000 || 0.016, 0.04);
    lastTime = time;

    if (mode === "podium") {
        updatePodium(dt);
    } else if (mode === "race" && player) {
        if (gameRunning) {
            updateRace(dt);
            speedDisplay.textContent = Math.round(player.speed * 3.6);
            timerDisplay.textContent = formatTime(raceTime);
        }

        lbTimer -= dt;
        if (lbTimer <= 0) {
            updateLeaderboard();
            lbTimer = 0.2;
        }

        updateSmoke(dt);
        updateCamera(dt);
    }

    updateAudio(dt);

    renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

// =====================================================
// INITIALIZE
// =====================================================

renderDriverSelection();
cameraSelect.value = "tv";
animate();
