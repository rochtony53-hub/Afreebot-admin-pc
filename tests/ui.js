'use strict';
/**
 * Controle de l'interface : charge renderer/index.html dans Chrome headless avec un faux window.api (le vrai service Node),
 * clique, remplit, et verifie le DOM. Ignore si Chrome / playwright ne sont pas disponibles.
 * Usage : node tests/ui.js [dossier-captures]
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const probe = spawnSync('python3', ['-c', 'import playwright'], { encoding: 'utf8' });
if (!chrome || probe.status !== 0) { console.log('UI : Chrome/playwright absents, controle ignore'); process.exit(0); }
const shots = process.argv[2] || '';
const py = path.join(__dirname, 'ui_check.py');
const r = spawnSync('python3', ['-I', py, chrome, path.join(__dirname, '..'), shots], { stdio: 'inherit', encoding: 'utf8' });
process.exit(r.status === 0 ? 0 : 1);
