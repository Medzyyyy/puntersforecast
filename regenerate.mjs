import { batchGeneratePredictions } from './server/prediction-engine.ts';

const matchIds = [
  '7f1415bf-ac1d-4968-88d5-8591a89c5b19',
  'dee34df7-16e1-4ac6-88c9-ecada12dcd5a',
  'd89b9bab-8b6e-416e-9444-e2b34e2f8e19',
  '422ba4f6-c6f5-425e-a1cc-d83c7b4162d1',
  '16384bbd-ffe4-4b40-830d-5bce9e07ab51',
  '7f45737e-438d-4b8a-996c-49229388926b'
];

console.log('Regenerating predictions for', matchIds.length, 'matches...');
await batchGeneratePredictions(matchIds);
console.log('Done!');
process.exit(0);
