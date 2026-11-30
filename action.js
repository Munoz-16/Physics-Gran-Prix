import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

// =====================================================
// PIXEL GRAND PRIX — CIRCUIT AND RACING ENGINE
// =====================================================

const $ = id => document.getElementById(id);

const container = $("three-container");

const menuScreen = $("menu-screen");
const raceScreen = $("race-screen");
const quizScreen = $("quiz-screen");
const resultsScreen = $("results-screen");

const startButton = $("start-button");
const menuButton = $("menu-button");
const restartButton = $("restart-button");

const speedDisplay = $("speed");
const lapDisplay = $("lap");
const positionDisplay = $("position");
const timerDisplay = $("timer");
const raceMessage = $("race-message");

const countdownElement = $("countdown");
const pitMessage = $("pit-message");

const questionTopic = $("question-topic");
const questionText = $("question-text");
const answersContainer = $("answers");
const feedback = $("feedback");

const cameraSelect = $("camera-select");

// =====================================================
// THREE.JS
// =====================================================

const scene = new THREE.Scene();

scene.background = new THREE.Color(0x9dc9e5);
scene.fog = new THREE.Fog(0x9dc9e5, 220, 650);

const camera = new THREE.PerspectiveCamera(
    68,
    window.innerWidth / window.innerHeight,
    0.1,
    1200
);

const renderer = new THREE.WebGLRenderer({
    antialias: true
});

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

container.appendChild(renderer.domElement);

// =====================================================
// LIGHTING AND ATMOSPHERE
// =====================================================

scene.add(
    new THREE.HemisphereLight(
        0xd9edff,
        0x53634a,
        2.0
    )
);

const sunlight = new THREE.DirectionalLight(
    0xfff1d7,
    3.1
);

sunlight.position.set(-130, 190, 100);
sunlight.castShadow = true;

sunlight.shadow.mapSize.set(4096, 4096);

sunlight.shadow.camera.left = -300;
sunlight.shadow.camera.right = 300;
sunlight.shadow.camera.top = 300;
sunlight.shadow.camera.bottom = -300;

sunlight.shadow.bias = -0.0002;
scene.add(sunlight);

// =====================================================
// GAME SETTINGS
// =====================================================

const TOTAL_LAPS = 3;

const MAX_SPEED = 47;
const ACCELERATION = 17;
const BRAKING = 33;
const DRAG = 4.5;

const ROAD_WIDTH = 17;
const TRACK_SAMPLES = 1000;

const MAX_STEERING_ANGLE = 0.42;
const WHEELBASE = 3.0;

const PIT_POSITION = 0.075;

let gameRunning = false;
let countdownActive = false;

let raceTime = 0;
let completedLaps = 0;
let score = 0;
let correctAnswers = 0;

let animationId = null;
let lastTime = 0;

const keys = {};

let pitRequired = false;
let pitServed = false;
let pitTimer = 0;

let lapInitialized = false;
let previousTrackProgress = 0;

let currentCameraMode = "tv";
let selectedDriverId = "nor";
let selectedDriver = null;

// Objects that the player must not drive through.
const solidObjects = [];

// =====================================================
// MATERIALS
// =====================================================

function material(color, roughness = 0.85, metalness = 0) {
    return new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness
    });
}

const asphaltMaterial = new THREE.MeshStandardMaterial({
    color: 0x30343a,
    roughness: 0.96,
    metalness: 0,
    side: THREE.DoubleSide
});

const concreteMaterial = material(0x8b9299);
const darkConcrete = material(0x4c5662);
const whiteMaterial = material(0xf4f4f0);
const redMaterial = material(0xd82e3e);
const blackMaterial = material(0x151a21);

// =====================================================
// TRACK DESIGN
// =====================================================

const trackPoints = [
    [-115, -75],
    [-75, -115],
    [-15, -128],
    [55, -125],
    [112, -105],
    [150, -70],
    [165, -25],
    [150, 12],
    [118, 35],
    [80, 28],
    [58, 55],
    [68, 100],
    [110, 130],
    [118, 170],
    [88, 205],
    [35, 215],
    [-25, 195],
    [-65, 160],
    [-82, 120],
    [-115, 100],
    [-155, 75],
    [-190, 35],
    [-198, -15],
    [-175, -58],
    [-145, -80]
].map(([x, z]) => new THREE.Vector3(x, 0, z));

const trackCurve = new THREE.CatmullRomCurve3(
    trackPoints,
    true,
    "catmullrom",
    0.32
);

const trackSamples = trackCurve.getSpacedPoints(TRACK_SAMPLES);
const trackLength = trackCurve.getLength();

function wrap(value) {
    return ((value % 1) + 1) % 1;
}

function getTrackPoint(progress) {
    return trackCurve.getPointAt(wrap(progress));
}

function getTrackTangent(progress) {
    return trackCurve.getTangentAt(wrap(progress)).normalize();
}

function getTrackNormal(progress) {
    const tangent = getTrackTangent(progress);

    return new THREE.Vector3(
        -tangent.z,
        0,
        tangent.x
    ).normalize();
}

// =====================================================
// GEOMETRY HELPERS
// =====================================================

function addBox(
    parent,
    width,
    height,
    depth,
    mat,
    x,
    y,
    z,
    rotation = 0,
    castShadow = true
) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        mat
    );

    mesh.position.set(x, y, z);
    mesh.rotation.y = rotation;

    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;

    parent.add(mesh);

    return mesh;
}

function addSolidObject(
    x,
    z,
    width,
    depth,
    rotation = 0
) {
    solidObjects.push({
        x,
        z,
        width,
        depth,
        rotation
    });
}

// =====================================================
// ROAD RIBBON GENERATOR
// =====================================================

function createRibbon(
    width,
    mat,
    yOffset,
    start = 0,
    end = 1,
    samples = TRACK_SAMPLES
) {
    const vertices = [];
    const indices = [];

    for (let i = 0; i <= samples; i++) {
        const t = start + (end - start) * (i / samples);

        const point = getTrackPoint(t);
        const normal = getTrackNormal(t);

        const left = point.clone().addScaledVector(
            normal,
            width / 2
        );

        const right = point.clone().addScaledVector(
            normal,
            -width / 2
        );

        vertices.push(
            left.x, yOffset, left.z,
            right.x, yOffset, right.z
        );

        if (i < samples) {
            const a = i * 2;

            indices.push(
                a, a + 1, a + 2,
                a + 1, a + 3, a + 2
            );
        }
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3)
    );

    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const mesh = new THREE.Mesh(geometry, mat);

    mesh.receiveShadow = true;
    scene.add(mesh);

    return mesh;
}

// =====================================================
// ASPHALT DETAILS
// =====================================================

function createRoadSurface() {
    createRibbon(
        ROAD_WIDTH + 12,
        material(0x9b9da0),
        0.015
    );

    createRibbon(
        ROAD_WIDTH + 7,
        material(0x252a30),
        0.035
    );

    createRibbon(
        ROAD_WIDTH,
        asphaltMaterial,
        0.065
    );

    // White edge lines.
    for (const side of [-1, 1]) {
        const edge = new THREE.Mesh(
            new THREE.BufferGeometry(),
            new THREE.MeshBasicMaterial({ color: 0xf4f4f0 })
        );

        const vertices = [];

        for (let i = 0; i <= TRACK_SAMPLES; i++) {
            const point = getTrackPoint(i / TRACK_SAMPLES);
            const normal = getTrackNormal(i / TRACK_SAMPLES);

            const edgePoint = point.clone().addScaledVector(
                normal,
                side * (ROAD_WIDTH / 2 - 0.12)
            );

            vertices.push(
                edgePoint.x - 0.09, 0.092, edgePoint.z,
                edgePoint.x + 0.09, 0.092, edgePoint.z
            );
        }

        const indices = [];

        for (let i = 0; i < TRACK_SAMPLES; i++) {
            const a = i * 2;

            indices.push(
                a, a + 1, a + 2,
                a + 1, a + 3, a + 2
            );
        }

        edge.geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(vertices, 3)
        );

        edge.geometry.setIndex(indices);
        edge.geometry.computeVertexNormals();

        scene.add(edge);
    }

    // Asphalt repair patches.
    for (let i = 0; i < 110; i++) {
        const t = Math.random();
        const p = getTrackPoint(t);
        const tangent = getTrackTangent(t);
        const normal = getTrackNormal(t);

        const offset = (Math.random() - 0.5) * (ROAD_WIDTH - 3);

        const patch = new THREE.Mesh(
            new THREE.PlaneGeometry(
                1.5 + Math.random() * 3,
                0.5 + Math.random() * 1.2
            ),
            new THREE.MeshBasicMaterial({
                color: 0x3b4047,
                transparent: true,
                opacity: 0.35,
                depthWrite: false
            })
        );

        const position = p.clone().addScaledVector(normal, offset);

        patch.rotation.x = -Math.PI / 2;
        patch.rotation.z = -Math.atan2(tangent.x, tangent.z);
        patch.position.set(position.x, 0.078, position.z);

        scene.add(patch);
    }
}
// =====================================================
// KERBS
// =====================================================

function createKerbs() {
    const green = material(0x087d42);
    const yellow = material(0xf3d329);
    const curbWidth = 1.45;
    const segmentLength = trackLength / TRACK_SAMPLES * 5;

    for (let i = 0; i < TRACK_SAMPLES; i += 5) {
        const t = i / TRACK_SAMPLES;
        const p = getTrackPoint(t);
        const next = getTrackPoint((i + 5) / TRACK_SAMPLES);
        const tangent = next.clone().sub(p);
        const rotation = Math.atan2(tangent.x, tangent.z);

        for (const side of [-1, 1]) {
            const normal = getTrackNormal(t);
            const position = p.clone().addScaledVector(
                normal,
                side * (ROAD_WIDTH / 2 + curbWidth / 2)
            );

            const curb = new THREE.Mesh(
                new THREE.BoxGeometry(
                    curbWidth,
                    0.16,
                    segmentLength + 0.12
                ),
                Math.floor(i / 5) % 2 === 0 ? yellow : green
            );

            curb.position.set(position.x, 0.13, position.z);
            curb.rotation.y = rotation;
            curb.receiveShadow = true;
            curb.castShadow = true;
            scene.add(curb);
        }
    }
}

// =====================================================
// TRACK MARKINGS
// =====================================================

function createTrackMarkings() {
    // Start / finish checkerboard.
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

    const start = getTrackPoint(0);
    const tangent = getTrackTangent(0);

    const finish = new THREE.Mesh(
        new THREE.PlaneGeometry(ROAD_WIDTH, 2),
        new THREE.MeshBasicMaterial({
            map: texture,
            side: THREE.DoubleSide
        })
    );

    finish.rotation.x = -Math.PI / 2;
    finish.rotation.z = -Math.atan2(tangent.x, tangent.z);
    finish.position.set(start.x, 0.12, start.z);

    scene.add(finish);

    // Broken center reference markings.
    for (let i = 0; i < TRACK_SAMPLES; i += 28) {
        const t1 = i / TRACK_SAMPLES;
        const t2 = Math.min(1, (i + 12) / TRACK_SAMPLES);

        const a = getTrackPoint(t1);
        const b = getTrackPoint(t2);
        const direction = b.clone().sub(a);

        const dash = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 0.025, direction.length()),
            new THREE.MeshBasicMaterial({ color: 0xc8cbd0 })
        );

        dash.position.copy(a.clone().add(b).multiplyScalar(0.5));
        dash.position.y = 0.105;
        dash.rotation.y = Math.atan2(direction.x, direction.z);

        scene.add(dash);
    }
}

// =====================================================
// TRACK BARRIERS
// =====================================================

function createBarriers() {
    const railMaterial = material(0xb8c1c9, 0.5, 0.35);
    const supportMaterial = material(0x454e58, 0.7, 0.2);

    for (const side of [-1, 1]) {
        const railPoints = [];

        for (let i = 0; i <= TRACK_SAMPLES; i++) {
            const t = i / TRACK_SAMPLES;

            const p = getTrackPoint(t).addScaledVector(
                getTrackNormal(t),
                side * (ROAD_WIDTH / 2 + 5.5)
            );

            p.y = 1.15;
            railPoints.push(p);
        }

        for (const height of [0.65, 1.25]) {
            const railCurve = railPoints.map(p =>
                new THREE.Vector3(p.x, height, p.z)
            );

            const railPath = new THREE.CatmullRomCurve3(
                railCurve,
                false
            );

            const rail = new THREE.Mesh(
                new THREE.TubeGeometry(
                    railPath,
                    TRACK_SAMPLES,
                    0.19,
                    8,
                    false
                ),
                railMaterial
            );

            rail.castShadow = true;
            scene.add(rail);
        }

        // Supports and barrier panels.
        for (let i = 0; i < TRACK_SAMPLES; i += 9) {
            const p = railPoints[i];

            addBox(
                scene,
                0.28,
                1.5,
                0.35,
                supportMaterial,
                p.x,
                0.65,
                p.z
            );
        }

        for (let i = 0; i < TRACK_SAMPLES; i += 18) {
            const t = i / TRACK_SAMPLES;
            const p = getTrackPoint(t);
            const n = getTrackNormal(t);

            const position = p.clone().addScaledVector(
                n,
                side * (ROAD_WIDTH / 2 + 5.45)
            );

            const next = getTrackPoint((i + 18) / TRACK_SAMPLES);
            const dir = next.clone().sub(p);

            const panel = new THREE.Mesh(
                new THREE.BoxGeometry(0.22, 0.65, 7),
                Math.floor(i / 18) % 2 === 0
                    ? whiteMaterial
                    : redMaterial
            );

            panel.position.set(position.x, 0.85, position.z);
            panel.rotation.y = Math.atan2(dir.x, dir.z);

            scene.add(panel);
        }
    }

    // Tyre walls in selected corners.
    for (const t of [0.28, 0.42, 0.63, 0.83]) {
        const p = getTrackPoint(t);
        const n = getTrackNormal(t);
        const tangent = getTrackTangent(t);

        for (const side of [-1, 1]) {
            for (let i = 0; i < 8; i++) {
                const position = p.clone()
                    .addScaledVector(n, side * (ROAD_WIDTH / 2 + 8))
                    .addScaledVector(tangent, i * 0.8 - 3);

                const tyre = new THREE.Mesh(
                    new THREE.TorusGeometry(0.55, 0.25, 8, 14),
                    blackMaterial
                );

                tyre.rotation.x = Math.PI / 2;
                tyre.position.set(position.x, 0.45, position.z);

                scene.add(tyre);
            }
        }
    }
}

// =====================================================
// TEXT SPRITES AND SIGNS
// =====================================================

function makeTextSprite(text, textColor = "#ffffff", bg = "#182333") {
    const canvas = document.createElement("canvas");

    canvas.width = 512;
    canvas.height = 128;

    const ctx = canvas.getContext("2d");

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);

    ctx.fillStyle = textColor;
    ctx.font = "bold 42px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 64);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture })
    );

    sprite.scale.set(9, 2.25, 1);

    return sprite;
}

function createSign(x, z, text, color = 0xed2939) {
    const sign = makeTextSprite(
        text,
        "#ffffff",
        "#" + color.toString(16).padStart(6, "0")
    );

    sign.position.set(x, 4, z);
    scene.add(sign);

    addBox(
        scene,
        0.35,
        3,
        0.35,
        darkConcrete,
        x,
        1.5,
        z
    );
}

function createBillboard(x, z, rotation, text, color = 0xed2939) {
    const board = new THREE.Group();

    const face = makeTextSprite(
        text,
        "#ffffff",
        "#" + color.toString(16).padStart(6, "0")
    );

    face.scale.set(17, 4.2, 1);
    board.add(face);

    addBox(board, 18, 0.45, 0.8, darkConcrete, 0, -2.3, 0);
    addBox(board, 0.5, 5, 0.5, darkConcrete, -7, -4.5, 0);
    addBox(board, 0.5, 5, 0.5, darkConcrete, 7, -4.5, 0);

    board.position.set(x, 7, z);
    board.rotation.y = rotation;

    scene.add(board);
    addSolidObject(x, z, 18, 1.5, rotation);
}

// =====================================================
// GRANDSTANDS
// =====================================================

function createGrandstand(x, z, rotation = 0) {
    const stand = new THREE.Group();

    const concrete = material(0x747e8c);
    const seats = [
        material(0xd52c3b),
        material(0xe8e8e8),
        material(0x253c5a)
    ];

    addBox(stand, 40, 2, 12, concrete, 0, 1, 0);

    for (let row = 0; row < 6; row++) {
        addBox(
            stand,
            38 - row * 0.7,
            0.7,
            1.5,
            material(0x667587),
            0,
            2.1 + row * 0.7,
            -4 + row * 1.6
        );

        for (let col = 0; col < 22; col++) {
            const seat = new THREE.Mesh(
                new THREE.BoxGeometry(1.1, 0.55, 0.8),
                seats[(col + row) % seats.length]
            );

            seat.position.set(
                -18 + col * 1.7,
                2.6 + row * 0.7,
                -4 + row * 1.6
            );

            stand.add(seat);
        }
    }

    addBox(
        stand,
        43,
        0.8,
        15,
        material(0x222b37, 0.5, 0.2),
        0, 8.8, 0
    );

    addBox(stand, 0.7, 8, 0.7, darkConcrete, -20, 4, 0);
    addBox(stand, 0.7, 8, 0.7, darkConcrete, 20, 4, 0);

    stand.position.set(x, 0, z);
    stand.rotation.y = rotation;

    scene.add(stand);
    addSolidObject(x, z, 44, 17, rotation);
}

// =====================================================
// TREES
// =====================================================

function createTree(x, z, scale = 1) {
    const tree = new THREE.Group();

    const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.55, 3, 8),
        material(0x60412c)
    );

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

    tree.traverse(object => {
        if (object.isMesh) object.castShadow = true;
    });

    scene.add(tree);
    addSolidObject(x, z, 2.2 * scale, 2.2 * scale);
}

// =====================================================
// ENVIRONMENT
// =====================================================

function isClearOfTrack(x, z, minDistance = 27) {
    let nearest = Infinity;

    for (let i = 0; i < TRACK_SAMPLES; i += 4) {
        const p = trackSamples[i];

        nearest = Math.min(
            nearest,
            Math.hypot(x - p.x, z - p.z)
        );
    }

    return nearest > minDistance;
}

function createPaddock() {
    const p = getTrackPoint(0.09);
    const n = getTrackNormal(0.09);
    const center = p.clone().addScaledVector(n, 75);

    const paddock = new THREE.Mesh(
        new THREE.BoxGeometry(85, 0.25, 48),
        material(0x777e85)
    );

    paddock.position.set(center.x, 0.02, center.z);
    scene.add(paddock);

    for (let i = 0; i < 8; i++) {
        addBox(
            scene,
            0.18,
            0.03,
            38,
            whiteMaterial,
            center.x - 35 + i * 10,
            0.17,
            center.z
        );
    }

    const buildingPosition = center.clone().add(
        new THREE.Vector3(0, 0, 36)
    );

    const building = new THREE.Group();

    addBox(building, 32, 7, 12, material(0xd3d7dc), 0, 3.5, 0);
    addBox(building, 34, 0.8, 14, material(0x263141), 0, 7.4, 0);
    addBox(building, 29, 2.3, 0.25, material(0x243e5c), 0, 3.7, 6.1);

    building.position.copy(buildingPosition);
    scene.add(building);

    addSolidObject(buildingPosition.x, buildingPosition.z, 34, 14);
}

function createLightingTower(x, z) {
    const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.35, 16, 8),
        material(0x606a75, 0.55, 0.35)
    );

    pole.position.set(x, 8, z);
    pole.castShadow = true;
    scene.add(pole);

    const head = new THREE.Group();

    addBox(head, 4, 1, 1.2, material(0x303944), 0, 0, 0);

    for (let i = 0; i < 4; i++) {
        const lamp = new THREE.Mesh(
            new THREE.PlaneGeometry(0.65, 0.65),
            new THREE.MeshBasicMaterial({ color: 0xfff4cf })
        );

        lamp.position.set(-1.35 + i * 0.9, 0, 0.62);
        head.add(lamp);
    }

    head.position.set(x, 16, z);
    scene.add(head);
}

function createEnvironment() {
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(1000, 1000),
        material(0x588d4a, 1)
    );

    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.25;
    ground.receiveShadow = true;
    scene.add(ground);

    createRibbon(
        ROAD_WIDTH + 22,
        material(0x777d72),
        0.005
    );

    for (let i = 0; i < 260; i++) {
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

    let treesCreated = 0;
    let attempts = 0;

    while (treesCreated < 100 && attempts < 800) {
        attempts++;

        const x = (Math.random() - 0.5) * 520;
        const z = (Math.random() - 0.5) * 470;

        if (isClearOfTrack(x, z, 35)) {
            createTree(x, z, 0.8 + Math.random() * 0.7);
            treesCreated++;
        }
    }

    createGrandstand(-180, -115, 0.3);
    createGrandstand(175, -140, -0.55);
    createGrandstand(195, 115, 1.0);

    createBillboard(-35, -150, 0.1, "BOLIVAR RACING", 0xed2939);
    createBillboard(195, -25, Math.PI / 2, "PIXEL GRAND PRIX", 0x263f61);
    createBillboard(-160, 145, -0.7, "RACE. THINK. WIN.", 0xd5a72c);

    createPaddock();

    [
        [-200, -80],
        [15, -160],
        [190, 35],
        [-120, 190],
        [100, 225],
        [180, -170]
    ].forEach(([x, z]) => createLightingTower(x, z));
}

// =====================================================
// PIT LANE
// =====================================================

function createPitLane() {
    const pitStart = 0.025;
    const pitEnd = 0.145;
    const offset = 23;
    const samples = 180;

    const vertices = [];
    const indices = [];

    for (let i = 0; i <= samples; i++) {
        const t = pitStart + (pitEnd - pitStart) * (i / samples);
        const p = getTrackPoint(t);
        const n = getTrackNormal(t);

        const center = p.clone().addScaledVector(n, offset);
        const left = center.clone().addScaledVector(n, 4);
        const right = center.clone().addScaledVector(n, -4);

        vertices.push(
            left.x, 0.075, left.z,
            right.x, 0.075, right.z
        );

        if (i < samples) {
            const a = i * 2;
            indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3)
    );

    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const pitRoad = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
            color: 0x30343a,
            roughness: 0.95,
            side: THREE.DoubleSide
        })
    );

    pitRoad.receiveShadow = true;
    scene.add(pitRoad);

    // Pit lane markings.
    for (const side of [-1, 1]) {
        const points = [];

        for (let i = 0; i <= samples; i++) {
            const t = pitStart + (pitEnd - pitStart) * (i / samples);
            const p = getTrackPoint(t);
            const n = getTrackNormal(t);

            const center = p.clone().addScaledVector(n, offset);
            center.addScaledVector(n, side * 4);

            points.push(center);
        }

        const line = new THREE.Mesh(
            new THREE.TubeGeometry(
                new THREE.CatmullRomCurve3(points),
                samples,
                0.07,
                5,
                false
            ),
            new THREE.MeshBasicMaterial({ color: 0xffffff })
        );

        scene.add(line);
    }

    createSign(
        getTrackPoint(pitStart).x + 8,
        getTrackPoint(pitStart).z + 12,
        "PIT ENTRY",
        0xffd43b
    );

    createSign(
        getTrackPoint(pitEnd).x + 8,
        getTrackPoint(pitEnd).z + 12,
        "PIT EXIT",
        0x43d17d
    );
}

// =====================================================
// COMPLETE TRACK CREATION
// =====================================================

function createTrack() {
    createRoadSurface();
    createKerbs();
    createTrackMarkings();
    createPitLane();
    createBarriers();
}

// =====================================================
// BUILD THE WORLD
// =====================================================

createEnvironment();
createTrack();
// =====================================================
// FORMULA 1 — 2026 DRIVER GRID
// =====================================================

const drivers = [
    { id: "nor", number: 1, name: "Lando Norris", team: "McLaren", color: 0xff8000, secondary: 0x182b45 },
    { id: "pia", number: 81, name: "Oscar Piastri", team: "McLaren", color: 0xff8000, secondary: 0x182b45 },

    { id: "lec", number: 16, name: "Charles Leclerc", team: "Ferrari", color: 0xe80020, secondary: 0xffffff },
    { id: "ham", number: 44, name: "Lewis Hamilton", team: "Ferrari", color: 0xe80020, secondary: 0xffffff },

    { id: "ver", number: 3, name: "Max Verstappen", team: "Red Bull", color: 0x183b82, secondary: 0xf5d442 },
    { id: "had", number: 6, name: "Isack Hadjar", team: "Red Bull", color: 0x183b82, secondary: 0xf5d442 },

    { id: "rus", number: 63, name: "George Russell", team: "Mercedes", color: 0x00a19c, secondary: 0x17212b },
    { id: "ant", number: 12, name: "Kimi Antonelli", team: "Mercedes", color: 0x00a19c, secondary: 0x17212b },

    { id: "alo", number: 14, name: "Fernando Alonso", team: "Aston Martin", color: 0x00665e, secondary: 0xb8e6ce },
    { id: "str", number: 18, name: "Lance Stroll", team: "Aston Martin", color: 0x00665e, secondary: 0xb8e6ce },

    { id: "gas", number: 10, name: "Pierre Gasly", team: "Alpine", color: 0xf078b5, secondary: 0x1763b5 },
    { id: "col", number: 43, name: "Franco Colapinto", team: "Alpine", color: 0xf078b5, secondary: 0x1763b5 },

    { id: "oco", number: 31, name: "Esteban Ocon", team: "Haas", color: 0xffffff, secondary: 0xe51c2a },
    { id: "bea", number: 87, name: "Oliver Bearman", team: "Haas", color: 0xffffff, secondary: 0xe51c2a },

    { id: "law", number: 30, name: "Liam Lawson", team: "Racing Bulls", color: 0x6699ff, secondary: 0xffffff },
    { id: "lin", number: 41, name: "Arvid Lindblad", team: "Racing Bulls", color: 0x6699ff, secondary: 0xffffff },

    { id: "alb", number: 23, name: "Alexander Albon", team: "Williams", color: 0x1266dc, secondary: 0xffffff },
    { id: "sai", number: 55, name: "Carlos Sainz", team: "Williams", color: 0x1266dc, secondary: 0xffffff },

    { id: "hul", number: 27, name: "Nico Hulkenberg", team: "Audi", color: 0xe51d35, secondary: 0xffffff },
    { id: "bor", number: 5, name: "Gabriel Bortoleto", team: "Audi", color: 0xe51d35, secondary: 0xffffff },

    { id: "per", number: 11, name: "Sergio Perez", team: "Cadillac", color: 0xffffff, secondary: 0x202b42 },
    { id: "bot", number: 77, name: "Valtteri Bottas", team: "Cadillac", color: 0xffffff, secondary: 0x202b42 }
];

selectedDriver = drivers.find(d => d.id === selectedDriverId) || drivers[0];


// =====================================================
// DRIVER SELECTION SCREEN
// =====================================================

const selectionScreen = $("selection-screen");
const driverGrid = $("driver-grid");
const selectedDriverLabel = $("selected-driver-label");

const confirmSelectionButton = $("confirm-selection-button");
const backToMenuButton = $("back-to-menu-button");

function renderDriverSelection() {
    if (!driverGrid) {
        console.error("Missing #driver-grid in index.html");
        return;
    }

    driverGrid.innerHTML = "";

    drivers.forEach(driver => {
        const card = document.createElement("button");

        card.className = "driver-card";

        if (driver.id === selectedDriverId) {
            card.classList.add("selected");
        }

        card.style.setProperty(
            "--team-color",
            "#" + driver.color.toString(16).padStart(6, "0")
        );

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

    if (selectedDriverLabel) {
        selectedDriverLabel.textContent =
            `${selectedDriver.number} · ${selectedDriver.name} — ${selectedDriver.team}`;
    }
}

function showScreen(screen) {
    [
        menuScreen,
        selectionScreen,
        raceScreen,
        quizScreen,
        resultsScreen
    ].forEach(element => {
        if (element) element.classList.add("hidden");
    });

    screen.classList.remove("hidden");
}

startButton.addEventListener("click", () => {
    renderDriverSelection();
    showScreen(selectionScreen);
});

backToMenuButton.addEventListener("click", () => {
    showScreen(menuScreen);
});

confirmSelectionButton.addEventListener("click", () => {
    selectedDriver = drivers.find(d => d.id === selectedDriverId) || drivers[0];

    showScreen(raceScreen);
    resetRace();
    beginCountdown();
});


// =====================================================
// CAR MODEL
// =====================================================

const wheelMaterial = material(0x111318, 0.9);
const wheelHubMaterial = material(0xb7c0c9, 0.35, 0.6);
const glassMaterial = new THREE.MeshStandardMaterial({
    color: 0x182c3d,
    roughness: 0.2,
    metalness: 0.25
});

function createCar(driver, isPlayer = false) {
    const car = new THREE.Group();

    const primary = material(driver.color, 0.4, 0.18);
    const secondary = material(driver.secondary, 0.4, 0.15);

    // Main chassis.
    addBox(car, 1.45, 0.38, 3.25, primary, 0, 0.55, 0);

    // Lower floor.
    addBox(car, 1.9, 0.13, 3.5, blackMaterial, 0, 0.34, 0);

    // Nose cone.
    const nose = new THREE.Mesh(
        new THREE.ConeGeometry(0.48, 2.4, 4),
        primary
    );

    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0.53, 2.65);
    car.add(nose);

    // Front wing.
    addBox(car, 3.0, 0.13, 0.65, secondary, 0, 0.38, 3.55);
    addBox(car, 2.4, 0.1, 0.35, primary, 0, 0.49, 3.35);

    // Rear wing.
    addBox(car, 2.6, 0.16, 0.55, secondary, 0, 1.08, -2.15);
    addBox(car, 2.25, 0.12, 0.4, primary, 0, 0.95, -2.05);

    // Engine cover.
    addBox(car, 0.8, 0.75, 1.55, primary, 0, 0.8, -0.35);

    // Side pods.
    addBox(car, 0.65, 0.38, 1.6, primary, -0.93, 0.55, -0.15);
    addBox(car, 0.65, 0.38, 1.6, primary, 0.93, 0.55, -0.15);

    // Cockpit.
    const cockpit = new THREE.Mesh(
        new THREE.SphereGeometry(0.62, 16, 12),
        glassMaterial
    );

    cockpit.scale.set(0.8, 0.55, 1.25);
    cockpit.position.set(0, 0.9, 0.85);
    car.add(cockpit);

    // Driver helmet.
    const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 16, 12),
        material(0xf2d342, 0.3)
    );

    helmet.position.set(0, 1.12, 0.82);
    car.add(helmet);

    // Front wheels and rear wheels.
    const wheels = [];

    function createWheel(x, z, front) {
        const pivot = new THREE.Group();

        pivot.position.set(x, 0.43, z);

        const tyre = new THREE.Mesh(
            new THREE.CylinderGeometry(0.43, 0.43, 0.32, 20),
            wheelMaterial
        );

        tyre.rotation.z = Math.PI / 2;
        tyre.castShadow = true;
        tyre.receiveShadow = true;
        pivot.add(tyre);

        const hub = new THREE.Mesh(
            new THREE.CylinderGeometry(0.19, 0.19, 0.34, 16),
            wheelHubMaterial
        );

        hub.rotation.z = Math.PI / 2;
        pivot.add(hub);

        car.add(pivot);

        wheels.push({
            pivot,
            front,
            x
        });
    }

    createWheel(-0.94, 2.1, true);
    createWheel(0.94, 2.1, true);
    createWheel(-0.94, -1.85, false);
    createWheel(0.94, -1.85, false);

    // Front suspension arms.
    for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, 0.08, 1.15),
            blackMaterial
        );

        arm.position.set(side * 0.72, 0.48, 1.9);
        arm.rotation.y = side * -0.12;
        car.add(arm);
    }

    // Team color detail.
    addBox(car, 0.09, 0.08, 2.5, secondary, -0.48, 0.77, 0);
    addBox(car, 0.09, 0.08, 2.5, secondary, 0.48, 0.77, 0);

    car.userData.wheels = wheels;
    car.userData.driver = driver;
    car.userData.isPlayer = isPlayer;
    car.userData.collisionRadius = 2.05;

    return car;
}


// =====================================================
// PLAYER AND OPPONENTS
// =====================================================

const player = {
    mesh: null,
    speed: 0,
    heading: 0,
    steering: 0,
    progress: 0,
    lateral: 0,
    position: new THREE.Vector3(),
    oldPosition: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    lap: 0,
    finished: false
};

let opponents = [];

function createRaceCars() {
    if (player.mesh) scene.remove(player.mesh);

    opponents.forEach(opponent => {
        scene.remove(opponent.mesh);
    });

    player.mesh = createCar(selectedDriver, true);
    scene.add(player.mesh);

    opponents = [];

    const rivalDrivers = drivers.filter(
        driver => driver.id !== selectedDriver.id
    );

    rivalDrivers.forEach((driver, index) => {
        const mesh = createCar(driver, false);

        scene.add(mesh);

        opponents.push({
            driver,
            mesh,
            progress: wrap(0.99 - index * 0.001),
            lateral: (index % 3 - 1) * 2.2,
            speed: 32 + Math.random() * 5,
            targetSpeed: 34 + Math.random() * 5,
            finished: false
        });
    });
}


// =====================================================
// TRACK POSITIONING
// =====================================================

function placeCarOnTrack(car, progress, lateral = 0) {
    const p = getTrackPoint(progress);
    const tangent = getTrackTangent(progress);
    const normal = getTrackNormal(progress);

    const position = p.clone().addScaledVector(normal, lateral);

    car.position.set(position.x, 0.06, position.z);

    const heading = Math.atan2(tangent.x, tangent.z);
    car.rotation.y = heading;

    return position;
}

function findNearestTrackProgress(position) {
    let nearestDistance = Infinity;
    let nearestProgress = 0;
    let nearestLateral = 0;

    for (let i = 0; i < TRACK_SAMPLES; i += 2) {
        const t = i / TRACK_SAMPLES;
        const p = getTrackPoint(t);
        const distance = Math.hypot(
            position.x - p.x,
            position.z - p.z
        );

        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestProgress = t;

            const n = getTrackNormal(t);

            nearestLateral =
                (position.x - p.x) * n.x +
                (position.z - p.z) * n.z;
        }
    }

    return {
        progress: nearestProgress,
        lateral: nearestLateral,
        distance: nearestDistance
    };
}


// =====================================================
// WHEEL ANIMATION
// =====================================================

function animateWheels(car, speed, steering = 0, dt = 0.016) {
    const wheels = car.userData.wheels || [];

    wheels.forEach(wheel => {
        wheel.pivot.rotation.x -= speed * dt * 0.85;

        if (wheel.front) {
            wheel.pivot.rotation.y = steering * 0.32;
        }
    });
}


// =====================================================
// KEYBOARD INPUT
// =====================================================

window.addEventListener("keydown", event => {
    keys[event.code] = true;

    if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)
    ) {
        event.preventDefault();
    }

    if (event.code === "KeyC" && gameRunning) {
        const modes = ["tv", "chase", "hood", "cockpit"];
        const current = modes.indexOf(currentCameraMode);

        setCameraMode(modes[(current + 1) % modes.length]);
    }
});

window.addEventListener("keyup", event => {
    keys[event.code] = false;
});

function isPressed(...codes) {
    return codes.some(code => keys[code]);
}


// =====================================================
// CAMERA SYSTEM
// =====================================================

function setCameraMode(mode) {
    currentCameraMode = mode;

    if (cameraSelect) {
        cameraSelect.value = mode;
    }
}

cameraSelect.addEventListener("change", () => {
    setCameraMode(cameraSelect.value);
});

function updateCamera(dt) {
    if (!player.mesh) return;

    const car = player.mesh;

    const forward = new THREE.Vector3(
        Math.sin(car.rotation.y),
        0,
        Math.cos(car.rotation.y)
    );

    const target = car.position.clone();

    let desiredPosition;

    if (currentCameraMode === "chase") {
        desiredPosition = car.position.clone()
            .addScaledVector(forward, -10)
            .add(new THREE.Vector3(0, 5.5, 0));

    } else if (currentCameraMode === "hood") {
        desiredPosition = car.position.clone()
            .addScaledVector(forward, 1.1)
            .add(new THREE.Vector3(0, 1.6, 0));

    } else if (currentCameraMode === "cockpit") {
        desiredPosition = car.position.clone()
            .addScaledVector(forward, 0.3)
            .add(new THREE.Vector3(0, 1.4, 0));

    } else {
        // Broadcast camera.
        const track = findNearestTrackProgress(car.position);
        const normal = getTrackNormal(track.progress);

        desiredPosition = car.position.clone()
            .addScaledVector(normal, 21)
            .addScaledVector(forward, -9)
            .add(new THREE.Vector3(0, 20, 0));
    }

    const smoothness = 1 - Math.exp(-4 * dt);

    camera.position.lerp(desiredPosition, smoothness);

    const lookTarget = target.clone()
        .addScaledVector(forward, currentCameraMode === "tv" ? 2 : 6);

    camera.lookAt(lookTarget);
}


// =====================================================
// COLLISION SYSTEM
// =====================================================

function resolveTrackBoundary() {
    const track = findNearestTrackProgress(player.mesh.position);

    const safeLimit = ROAD_WIDTH / 2 + 2.0;

    if (Math.abs(track.lateral) > safeLimit) {
        const normal = getTrackNormal(track.progress);

        const correctedLateral = Math.sign(track.lateral) * safeLimit;

        const center = getTrackPoint(track.progress);

        player.mesh.position.x =
            center.x + normal.x * correctedLateral;

        player.mesh.position.z =
            center.z + normal.z * correctedLateral;

        player.speed *= 0.88;
    }
}

function resolveWorldCollisions() {
    const position = player.mesh.position;

    for (const object of solidObjects) {
        const dx = position.x - object.x;
        const dz = position.z - object.z;

        const cos = Math.cos(-object.rotation);
        const sin = Math.sin(-object.rotation);

        const localX = dx * cos - dz * sin;
        const localZ = dx * sin + dz * cos;

        const halfW = object.width / 2 + 1.15;
        const halfD = object.depth / 2 + 1.15;

        if (
            Math.abs(localX) < halfW &&
            Math.abs(localZ) < halfD
        ) {
            player.mesh.position.copy(player.oldPosition);
            player.speed *= 0.65;
            break;
        }
    }
}

function resolveCarCollisions() {
    for (const opponent of opponents) {
        const other = opponent.mesh;

        const dx = player.mesh.position.x - other.position.x;
        const dz = player.mesh.position.z - other.position.z;

        const distance = Math.hypot(dx, dz);
        const minDistance = 3.3;

        if (distance < minDistance && distance > 0.001) {
            const nx = dx / distance;
            const nz = dz / distance;

            const overlap = minDistance - distance;

            player.mesh.position.x += nx * overlap * 0.72;
            player.mesh.position.z += nz * overlap * 0.72;

            other.position.x -= nx * overlap * 0.28;
            other.position.z -= nz * overlap * 0.28;

            player.speed *= 0.82;
            opponent.speed *= 0.94;
        }
    }
}


// =====================================================
// PLAYER PHYSICS
// =====================================================

function updatePlayer(dt) {
    if (!player.mesh || !gameRunning) return;

    player.oldPosition.copy(player.mesh.position);

    const accelerating = isPressed("KeyW", "ArrowUp");
    const braking = isPressed("KeyS", "ArrowDown");

    const left = isPressed("KeyA", "ArrowLeft");
    const right = isPressed("KeyD", "ArrowRight");

    if (accelerating) {
        player.speed += ACCELERATION * dt;
    } else {
        player.speed -= DRAG * dt;
    }

    if (braking) {
        player.speed -= BRAKING * dt;
    }

    player.speed = THREE.MathUtils.clamp(
        player.speed,
        0,
        MAX_SPEED
    );

    const steeringInput = (left ? 1 : 0) - (right ? 1 : 0);

    const speedRatio = player.speed / MAX_SPEED;

    const steeringTarget =
        steeringInput * MAX_STEERING_ANGLE *
        (0.4 + speedRatio * 0.6);

    player.steering = THREE.MathUtils.lerp(
        player.steering,
        steeringTarget,
        1 - Math.exp(-7 * dt)
    );

    const yawRate =
        player.speed / WHEELBASE *
        Math.tan(player.steering);

    player.mesh.rotation.y += yawRate * dt;

    const forward = new THREE.Vector3(
        Math.sin(player.mesh.rotation.y),
        0,
        Math.cos(player.mesh.rotation.y)
    );

    player.velocity.copy(forward).multiplyScalar(player.speed);

    player.mesh.position.addScaledVector(
        forward,
        player.speed * dt
    );

    // Keep the car visually grounded.
    player.mesh.position.y = 0.06;

    resolveTrackBoundary();
    resolveWorldCollisions();
    resolveCarCollisions();

    animateWheels(player.mesh, player.speed, player.steering, dt);

    updatePlayerProgress();
}


// =====================================================
// RACE PROGRESS
// =====================================================

function updatePlayerProgress() {
    const track = findNearestTrackProgress(player.mesh.position);

    player.progress = track.progress;
    player.lateral = track.lateral;

    if (!lapInitialized) {
        previousTrackProgress = player.progress;
        lapInitialized = true;
        return;
    }

    // Detect crossing the finish line.
    if (
        previousTrackProgress > 0.85 &&
        player.progress < 0.15 &&
        player.speed > 3
    ) {
        completedLaps++;

        if (completedLaps >= TOTAL_LAPS) {
            finishRace();
        } else {
            showPhysicsQuestion();
        }
    }

    previousTrackProgress = player.progress;

    if (lapDisplay) {
        lapDisplay.textContent = `${completedLaps + 1} / ${TOTAL_LAPS}`;
    }
}


// =====================================================
// OPPONENT AI
// =====================================================

function updateOpponents(dt) {
    opponents.forEach(opponent => {
        const distanceAhead = wrap(opponent.progress - player.progress);

        // Basic race pace and small speed variations.
        const desiredSpeed = opponent.targetSpeed;

        opponent.speed = THREE.MathUtils.lerp(
            opponent.speed,
            desiredSpeed,
            1 - Math.exp(-1.8 * dt)
        );

        const progressStep =
            (opponent.speed / trackLength) * dt;

        opponent.progress = wrap(
            opponent.progress + progressStep
        );

        // Avoid bunching up by varying racing lines.
        const laneVariation = Math.sin(opponent.progress * Math.PI * 12) * 0.3;

        const position = placeCarOnTrack(
            opponent.mesh,
            opponent.progress,
            opponent.lateral + laneVariation
        );

        opponent.mesh.position.copy(position);
        opponent.mesh.position.y = 0.06;

        animateWheels(opponent.mesh, opponent.speed, 0, dt);
    });
}


// =====================================================
// RACE POSITION
// =====================================================

function updatePosition() {
    const racers = [
        {
            id: "player",
            progress: completedLaps + player.progress
        },
        ...opponents.map(opponent => ({
            id: opponent.driver.id,
            progress: opponent.progress
        }))
    ];

    racers.sort((a, b) => b.progress - a.progress);

    const position = racers.findIndex(
        racer => racer.id === "player"
    ) + 1;

    if (positionDisplay) {
        positionDisplay.textContent = `${position} / 22`;
    }
}


// =====================================================
// PHYSICS QUESTIONS
// =====================================================

const questions = [
    {
        topic: "FREE FALL",
        question: "A ball is dropped from a height of 20 m. Approximately how long does it take to reach the ground? Use g = 9.8 m/s².",
        answers: ["1.0 s", "2.0 s", "3.5 s", "4.5 s"],
        correct: 1,
        explanation: "Using h = ½gt², t = √(2h/g) ≈ 2.02 seconds."
    },
    {
        topic: "FREE FALL",
        question: "An object is thrown vertically upward. What is its velocity at the highest point?",
        answers: ["9.8 m/s", "Zero", "19.6 m/s", "It remains constant"],
        correct: 1,
        explanation: "At the highest point, the instantaneous vertical velocity is zero."
    },
    {
        topic: "PROJECTILE MOTION",
        question: "A ball is launched horizontally. What happens to its horizontal velocity if air resistance is ignored?",
        answers: ["It increases", "It decreases", "It remains constant", "It becomes zero"],
        correct: 2,
        explanation: "With no horizontal acceleration, horizontal velocity stays constant."
    },
    {
        topic: "PROJECTILE MOTION",
        question: "Which force causes a projectile to follow a curved path?",
        answers: ["Friction only", "Gravity", "Magnetism", "Air pressure only"],
        correct: 1,
        explanation: "Gravity produces the downward vertical acceleration."
    },
    {
        topic: "FREE FALL",
        question: "What is the approximate acceleration due to gravity near Earth's surface?",
        answers: ["4.9 m/s²", "9.8 m/s²", "15 m/s²", "20 m/s²"],
        correct: 1,
        explanation: "Near Earth's surface, g is approximately 9.8 m/s²."
    },
    {
        topic: "PROJECTILE MOTION",
        question: "In ideal projectile motion, which component of velocity changes because of gravity?",
        answers: ["Horizontal", "Vertical", "Both equally", "Neither"],
        correct: 1,
        explanation: "Gravity acts vertically, changing vertical velocity."
    }
];

let currentQuestion = null;
let questionAnswered = false;

function showPhysicsQuestion() {
    gameRunning = false;

    currentQuestion =
        questions[Math.floor(Math.random() * questions.length)];

    questionAnswered = false;

    questionTopic.textContent = currentQuestion.topic;
    questionText.textContent = currentQuestion.question;

    feedback.textContent = "";
    answersContainer.innerHTML = "";

    currentQuestion.answers.forEach((answer, index) => {
        const button = document.createElement("button");

        button.className = "answer-button";
        button.textContent =
            `${String.fromCharCode(65 + index)}. ${answer}`;

        button.addEventListener("click", () => {
            answerQuestion(index);
        });

        answersContainer.appendChild(button);
    });

    showScreen(quizScreen);
}

function answerQuestion(index) {
    if (questionAnswered) return;

    questionAnswered = true;

    const buttons = answersContainer.querySelectorAll("button");

    buttons.forEach(button => {
        button.disabled = true;
    });

    if (index === currentQuestion.correct) {
        score += 100;
        correctAnswers++;

        feedback.textContent =
            "CORRECT! +100 POINTS. " + currentQuestion.explanation;

        feedback.style.color = "#4be08c";

    } else {
        pitRequired = true;

        feedback.textContent =
            "INCORRECT! PIT LANE PENALTY. " +
            currentQuestion.explanation;

        feedback.style.color = "#ff6873";
    }

    setTimeout(() => {
        if (completedLaps >= TOTAL_LAPS) {
            finishRace();
        } else {
            showScreen(raceScreen);

            if (pitRequired && !pitServed) {
                startPitPenalty();
            } else {
                gameRunning = true;
            }
        }
    }, 3000);
}


// =====================================================
// PIT PENALTY
// =====================================================

function startPitPenalty() {
    gameRunning = false;
    pitTimer = 5;

    if (pitMessage) {
        pitMessage.classList.remove("hidden");
    }

    const interval = setInterval(() => {
        pitTimer--;

        if (pitTimer <= 0) {
            clearInterval(interval);

            if (pitMessage) {
                pitMessage.classList.add("hidden");
            }

            pitRequired = false;
            pitServed = true;

            gameRunning = true;
        }
    }, 1000);
}


// =====================================================
// COUNTDOWN
// =====================================================

function beginCountdown() {
    gameRunning = false;
    countdownActive = true;

    let count = 3;

    countdownElement.classList.remove("hidden");
    countdownElement.textContent = count;

    const interval = setInterval(() => {
        count--;

        if (count > 0) {
            countdownElement.textContent = count;
        } else if (count === 0) {
            countdownElement.textContent = "GO!";
        } else {
            clearInterval(interval);

            countdownElement.classList.add("hidden");

            countdownActive = false;
            gameRunning = true;

            raceMessage.textContent = "RACE STARTED!";
        }
    }, 1000);
}


// =====================================================
// TIMER
// =====================================================

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remaining = Math.floor(seconds % 60);

    return (
        String(minutes).padStart(2, "0") +
        ":" +
        String(remaining).padStart(2, "0")
    );
}


// =====================================================
// RESULTS
// =====================================================

function finishRace() {
    gameRunning = false;
    player.finished = true;

    const racers = [
        {
            id: "player",
            progress: completedLaps + player.progress
        },
        ...opponents.map(opponent => ({
            id: opponent.driver.id,
            progress: opponent.progress
        }))
    ];

    racers.sort((a, b) => b.progress - a.progress);

    const finalPosition = racers.findIndex(
        racer => racer.id === "player"
    ) + 1;

    const suffix =
        finalPosition === 1 ? "st" :
        finalPosition === 2 ? "nd" :
        finalPosition === 3 ? "rd" : "th";

    $("final-position").textContent =
        finalPosition + suffix;

    $("final-score").textContent =
        `${score} POINTS (${correctAnswers} CORRECT)`;

    showScreen(resultsScreen);
}

restartButton.addEventListener("click", () => {
    showScreen(selectionScreen);
    renderDriverSelection();
});

menuButton.addEventListener("click", () => {
    gameRunning = false;
    showScreen(menuScreen);
});


// =====================================================
// RESET RACE
// =====================================================

function resetRace() {
    raceTime = 0;
    completedLaps = 0;
    score = 0;
    correctAnswers = 0;

    pitRequired = false;
    pitServed = false;
    pitTimer = 0;

    lapInitialized = false;
    previousTrackProgress = 0;

    player.speed = 0;
    player.steering = 0;
    player.progress = 0;
    player.lateral = 0;
    player.finished = false;

    createRaceCars();

    // Starting grid.
    const startPosition = getTrackPoint(0);
    const tangent = getTrackTangent(0);

    player.mesh.position.copy(
        startPosition.clone().addScaledVector(
            getTrackNormal(0),
            -2
        )
    );

    player.mesh.position.y = 0.06;

    player.mesh.rotation.y = Math.atan2(
        tangent.x,
        tangent.z
    );

    player.progress = 0;

    opponents.forEach((opponent, index) => {
        opponent.progress = wrap(
            0.995 - index * 0.0018
        );

        opponent.lateral = (index % 4 - 1.5) * 2.2;

        placeCarOnTrack(
            opponent.mesh,
            opponent.progress,
            opponent.lateral
        );
    });

    speedDisplay.textContent = "0";
    lapDisplay.textContent = `1 / ${TOTAL_LAPS}`;
    timerDisplay.textContent = "00:00";

    raceMessage.textContent = "GET READY!";

    setCameraMode("tv");

    camera.position.set(0, 35, -35);
    camera.lookAt(player.mesh.position);

    gameRunning = false;

    if (pitMessage) {
        pitMessage.classList.add("hidden");
    }

    if (countdownElement) {
        countdownElement.classList.add("hidden");
    }
}


// =====================================================
// MAIN GAME LOOP
// =====================================================

function animate(time = 0) {
    animationId = requestAnimationFrame(animate);

    const dt = Math.min(
        (time - lastTime) / 1000 || 0.016,
        0.04
    );

    lastTime = time;

    if (gameRunning) {
        raceTime += dt;

        updatePlayer(dt);
        updateOpponents(dt);
        updatePosition();

        speedDisplay.textContent =
            Math.round(player.speed * 3.6);

        timerDisplay.textContent =
            formatTime(raceTime);
    }

    if (player.mesh) {
        updateCamera(dt);
    }

    renderer.render(scene, camera);
}


// =====================================================
// WINDOW RESIZE
// =====================================================

window.addEventListener("resize", () => {
    camera.aspect =
        window.innerWidth / window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );

    renderer.setPixelRatio(
        Math.min(window.devicePixelRatio, 2)
    );
});


// =====================================================
// INITIALIZE GAME
// =====================================================

renderDriverSelection();

setCameraMode("tv");

animate();