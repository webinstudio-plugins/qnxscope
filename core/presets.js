import { sampleFile } from '#sample-files';

// These are teaching fixtures. No hardware measurements or boot claims are implied.
const definitions = [
  {
    id: 'automotive-adas-71-to-80', name: 'Automotive ADAS Gateway',
    domain: 'Automotive', target: 'armle-v7 → aarch64le', expectedState: 'BLOCK_RELEASE',
    tagline: 'Migrate the image, policy and resource manager. Investigate the CAN bus lock.',
    buildfileName: 'adas-gateway.build', secpolName: 'adas-gateway.secpol',
    traceName: 'adas-traceprinter.csv', sourceName: 'adas_resmgr.c',
  },
  {
    id: 'medical-infusion-rtos', name: 'Medical Infusion Pump',
    domain: 'Medical', target: 'aarch64le', expectedState: 'BLOCK_RELEASE',
    tagline: 'Separate a mutex wait, an interrupt burst and delayed dispatch in a synthetic trace.',
    buildfileName: 'infusion-pump.build', secpolName: 'infusion-pump.secpol',
    traceName: 'infusion-trace.csv', sourceName: 'bolus_controller.c',
  },
  {
    id: 'qnx8-sensor-resmgr', name: 'Robotics Sensor Node',
    domain: 'Robotics', target: 'aarch64le', expectedState: 'QNX8_VERIFIED',
    tagline: 'A clean host audit of a sample sensor resource manager and synthetic trace.',
    buildfileName: 'sensor-node.build', secpolName: 'sensor-node.secpol',
    traceName: 'sensor-trace.csv', sourceName: 'main.c',
  },
];

export const SAMPLE_BUNDLES = definitions.map(def => ({
  ...def,
  ...Object.fromEntries(['buildfile', 'secpol', 'trace', 'source'].map(field =>
    [field, sampleFile(def.id, def[field + 'Name'])])),
}));

export { CODELAB_MODULES } from './lessons.js';
