import { mkdir,copyFile,rm } from 'node:fs/promises';
const entry=['index.html','marketplace.html','genesis.html','sample-credits.html','studio.html','workspace.html'];
const assets=['rebuild.css','workspace.css','studio.css','account.js','audio.js','config.js','rebuild-ui.mjs','rebuild-logic.mjs','rebuild-jobs.mjs','rebuild-import.mjs','rebuild-source-stems.mjs','rebuild-mixer.mjs','rebuild-midi.mjs','arrangement-sheet.mjs','rhythm-blueprints.mjs','score-import.mjs',
  'rebuild-transcription.mjs','rebuild-evaluator.mjs','rebuild-reference-pack.mjs','rebuild-basic-pitch.mjs','rebuild-vocals.mjs','rebuild-tempo.mjs','rebuild-accompaniment.mjs','sample-instruments.mjs','stem-engine.mjs','stem-worker.mjs','stem-core.mjs','storage.js','studio.js','workspace.js','workspace-rollout.mjs'];
const dist=new URL('../dist/',import.meta.url);
await rm(dist,{recursive:true,force:true});
await mkdir(dist,{recursive:true});
const bankFiles=['catalog.mjs','recorded-drums.mp3','recorded-keys-strings.mp3','recorded-lead.mp3'];
const samples=new URL('samples/',dist);
await mkdir(samples,{recursive:true});
await Promise.all([...entry,...assets].map(file=>copyFile(new URL('../'+file,import.meta.url),new URL(file,dist))).concat(bankFiles.map(file=>copyFile(new URL('../samples/'+file,import.meta.url),new URL(file,samples)))));
