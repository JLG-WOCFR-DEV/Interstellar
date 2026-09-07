'use strict';
// C0 contract + C1 layout. Panels are complete images, not UV halves.

function compareLayout(cssW, cssH){
  const w = Math.max(1, cssW|0), h = Math.max(1, cssH|0);
  return { mode: (w >= 720 && w >= h) ? 'side' : 'stack' };
}
function compareCanvasRects(canvasW, canvasH, mode){
  const W = Math.max(1, canvasW|0), H = Math.max(1, canvasH|0);
  if(mode === 'side'){
    const w0 = Math.max(1, W >> 1);
    return [{x:0,y:0,w:w0,h:H},{x:w0,y:0,w:W-w0,h:H}];
  }
  const h0 = Math.max(1, H >> 1);
  return [{x:0,y:0,w:W,h:h0},{x:0,y:h0,w:W,h:H-h0}];
}
function comparePanelSize(canvasW, canvasH, mode, q){
  const W = Math.max(1, canvasW|0), H = Math.max(1, canvasH|0);
  const s = (q > 0 && q <= 2) ? q : 0.7;
  if(mode === 'side')
    return [Math.max(2, Math.round((W/2)*s)), Math.max(2, Math.round(H*s))];
  return [Math.max(2, Math.round(W*s)), Math.max(2, Math.round((H/2)*s))];
}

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
  currentRenderer: 'two-complete-panels',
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

module.exports = {
  COMPARE_CONTRACT, FRAME_STATE_KEYS,
  compareLayout, compareCanvasRects, comparePanelSize
};
