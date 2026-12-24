'use strict';
/** Lance tous les tests : node tests/run.js */
const { spawnSync } = require('child_process');
const path = require('path');
let bad = 0;
for (const f of ['logic.js', 'cross.js', 'ui.js']) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit' });
  if (r.status !== 0) bad++;
}
process.exit(bad ? 1 : 0);
