// INTERNAL — imported ONLY by src/modes/ModeSwitcher.tsx.
// scripts/check-modes.ts FAILS THE BUILD if any other module imports this file.
// There is deliberately no other way to change modes: no events, no exported
// setter, no URL param. Every switch is a user gesture inside ModeSwitcher.
// (Spec §4.8: no automatic mode switching. Ever. docs/MODES.md D2.)

export { useModeSetterInternal } from './ModeContext';
