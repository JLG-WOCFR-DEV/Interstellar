'use strict';
// C0: frozen pair-of-views contract. C1 implements complete images.

const FRAME_STATE_KEYS = [
  'camPos', 'camRot', 't', 'diskTime', 'paused',
  'fov', 'focal', 'layout', 'panelSize',
  'expo', 'expoAuto', 'style',
  'bloomOn', 'stars', 'jets', 'bundles', 'hdr',
  'lensing', 'doppler', 'ana', 'ghost', 'ca', 'vig',
  'steps', 'q', 'dpr', 'sampleCount', 'historyWeight', 'jx', 'jy',
  'leftMetric', 'rightMetric', 'spin'
];

const COMPARE_CONTRACT = {
  version: 'C0',
  pair: { left: 'schwarzschild', right: 'kerr' },
  poseSpace: 'kerr-schild-cartesian',
  spinAxis: '+Y',
  diskPlane: 'y=0',
  layout: {
    sideBySideMinCssWidth: 720,
    stackWhenPortrait: true,
    fovAxis: 'vertical',
    fovShared: true
  },
  camera: {
    lockedModes: ['orbit', 'free', 'cinematic'],
    geodesicReference: 'kerr',
    geodesicStrictLock: false
  },
  exposure: {
    shared: true,
    adaptFrozenInCompare: true,
    presetMustNotAssign: 'settings.expo'
  },
  url: {
    flag: 'compare',
    on: '1',
    viewLinkWithoutFlagDisables: true,
    meaning: 'comparison mode, not half-frustum'
  },
  currentRenderer: 'single-frustum-uv-split',
  frameStateKeys: FRAME_STATE_KEYS,
  scenarios: [
    {
      id: 'spin-zero',
      cam: 'orbit',
      compare: true,
      spin: 0,
      paused: false,
      note: 'Kerr a*=0, same Cartesian pose; Physics alignment is a C1 test'
    },
    {
      id: 'resize',
      cam: 'orbit',
      compare: true,
      spin: 0.6,
      paused: false,
      note: 'Both panels resize together; resetAccum; layout may stack under 720 px'
    },
    {
      id: 'pause',
      cam: 'orbit',
      compare: true,
      spin: 0.6,
      paused: true,
      note: 'diskTime and geodesic freeze together; expo stays settings.expo'
    },
    {
      id: 'url-restore',
      cam: 'orbit',
      compare: true,
      spin: 0.6,
      paused: false,
      note: 'compare=1 restores the pair; view link without compare forces off'
    },
    {
      id: 'geodesic',
      cam: 'geodesic',
      compare: true,
      spin: 0.6,
      paused: true,
      note: 'Orbit referenced to Kerr; Sch panel gets the Cartesian snapshot only'
    }
  ]
};

module.exports = { COMPARE_CONTRACT, FRAME_STATE_KEYS };
