// Lists the app offers as quick-tap buttons. Edit these to change the presets.

export const BUILDING_TYPES = ['Strata', 'Commercial', 'Industrial'];

export const AREA_PRESETS = [
  'Parking', 'Ramp to parking', 'Bike room', 'Storage room', 'Garbage room',
  'Mechanical room', 'Electrical room', 'Staircase', 'Main entrance', 'Hallway',
  'Lobby', 'Exterior / around property', 'Roof',
];

// lampType / lamps are only filled in where the fixture name already says it.
// typicalW is shown as a hint in the "Watts per lamp" box, never saved as data.
export const FIXTURE_PRESETS = [
  { key: 't8_4ft_2l',   label: '4-ft 2-lamp T8 strip',          lampType: 'T8',  lamps: 2, typicalW: 32 },
  { key: 't12_4ft',     label: '4-ft T12 strip',                lampType: 'T12',            typicalW: 40 },
  { key: 'strip_8ft',   label: '8-ft strip',                                                typicalW: 59 },
  { key: 'troffer_2x4', label: '2x4 troffer',                                               typicalW: 32 },
  { key: 'troffer_2x2', label: '2x2 troffer',                                               typicalW: 17 },
  { key: 'cfl_round',   label: 'Round flush-mount CFL',         lampType: 'CFL',            typicalW: 26 },
  { key: 'pot',         label: 'Pot light',                                                 typicalW: 13 },
  { key: 'wall_pack',   label: 'Wall pack',                                                 typicalW: 175 },
  { key: 'bollard',     label: '30-inch post light (bollard)',                              typicalW: 70 },
  { key: 'pole',        label: 'Pole light',                                                typicalW: 250 },
  { key: 'high_bay',    label: 'High bay',                                                  typicalW: 400 },
  { key: 'vapour',      label: 'Vapour-tight',                                              typicalW: 32 },
  { key: 'other',       label: 'Other' },
];

export const LAMP_TYPES = ['T8', 'T12', 'T5', 'CFL', 'MH', 'HPS', 'Incandescent', 'Halogen', 'LED'];

// hoursPerYear is ready for the later "LED retrofit savings" feature.
export const HOURS_OPTIONS = [
  { value: '247',      label: '24/7',          hoursPerYear: 8760 },
  { value: 'dusk',     label: 'Dusk to dawn',  hoursPerYear: 4380 },
  { value: 'switched', label: 'Switched',      hoursPerYear: null },
  { value: 'custom',   label: 'Custom (hours per day)' },
];

export const fixturePreset = key => FIXTURE_PRESETS.find(p => p.key === key);
