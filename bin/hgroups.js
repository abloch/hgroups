#!/usr/bin/env node
import { main } from '../src/commands.js';

main(process.argv.slice(2)).catch((e) => {
  console.error(`hgroups: ${e.message}`);
  process.exit(1);
});
