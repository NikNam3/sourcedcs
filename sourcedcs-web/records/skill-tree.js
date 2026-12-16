'use strict';
/* The training tree, one document {version: 2, tree}: see public/js/skills-core.js. */
const skillsCore = require('../public/js/skills-core.js');
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

/* Skill tree migration: the old shape was { categories: [{ id, name, weight,
   squadrons?, modules: [{ id, title, description, min_pass_grade,
   prerequisites }] }] }. The new shape is a single recursive Module type —
   see public/js/skills-core.js. Each old category becomes a root Module
   (weight dropped); each old module becomes a child Module with exactly one
   grading item whose id equals the module's own id, so skill-grades.json
   needs no changes at all. Runs on every load, in memory: the new shape
   reaches the file with the next change. */
function normalizeSkillTree(raw) {
  if (raw && raw.version === 2 && Array.isArray(raw.tree)) return raw;

  const cats = (raw && Array.isArray(raw.categories)) ? raw.categories : [];
  const tree = cats.map(cat => ({
    id: cat.id,
    title: cat.name || cat.id,
    description: cat.description || '',
    squadrons: (Array.isArray(cat.squadrons) && cat.squadrons.length) ? cat.squadrons : undefined,
    requirements: [],
    subModules: (cat.modules || []).map(mod => ({
      id: mod.id,
      title: mod.title || mod.id,
      description: mod.description || '',
      requirements: Array.isArray(mod.prerequisites) ? mod.prerequisites : [],
      subModules: [],
      gradingItems: [{
        id: mod.id,
        min_pass_grade: skillsCore.VALID_GRADES.includes(mod.min_pass_grade) ? mod.min_pass_grade : 'G',
      }],
    })),
    gradingItems: [],
  }));

  return { version: 2, tree };
}

const file = openJson('skill-tree.json', { version: 2, tree: [] }, { upgrade: normalizeSkillTree });

async function get() {
  return ok(file.get());
}

async function replace(tree) {
  const invalid = skillsCore.validateTree(tree);
  if (invalid) return refused(400, invalid);
  return file.put(tree) || done(tree);
}

module.exports = { get, replace, normalizeSkillTree };
