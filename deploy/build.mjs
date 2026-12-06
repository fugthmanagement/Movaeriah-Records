import { mkdir, copyFile } from 'node:fs/promises';
const entry = ['index.html','marketplace.html','genesis.html','genesis-debug.html','studio.html','workspace.html'];
const assets = ['genesis.css','workspace.css','studio.css','account.js','audio.js','config.js','genesis-engine.mjs','rhythm-blueprints.mjs','root-composer.mjs','composer-harmony.mjs','focused-catalog.mjs','arrangement-sheet.mjs','genesis-ui.mjs','score-import.mjs','stem-engine.mjs','stem-worker.mjs','stem-core.mjs','storage.js','studio.js','workspace.js','workspace-rollout.mjs'];
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});
await Promise.all([...entry,...assets].map(file => copyFile(new URL('../'+file,import.meta.url),new URL('../dist/'+file,import.meta.url))));
