#!/usr/bin/env node
// Placeholder for a gate check the build has not written yet. It fails on purpose, so a gate can never pass by accident.
// The phase that owns the check replaces its line in package.json with the real command.
const [name, phase, missing] = process.argv.slice(2);
console.error(`${name}: not built yet. Phase ${phase} writes this check (docs/50-phases.md); replace its script in package.json.${missing ? ` What is missing: ${missing}.` : ''}`);
process.exit(1);
