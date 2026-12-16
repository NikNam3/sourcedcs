'use strict';
/* The rules of the training data that span collections. */
const skillsCore = require('../public/js/skills-core.js');
const skillTree = require('./skill-tree');
const grades = require('./grades');
const gradingRequests = require('./grading-requests');
const { done, refused } = require('./answers');

/* Grades an item. Once every item of its module has a grade, the pilot's
   requests for that module are closed: {grade, closed}. An item the tree does
   not know counts as a module of its own. */
async function setGrade(pilot, itemId, { grade, notes, gradedBy }) {
  const tree = await skillTree.get();
  if (tree.state !== 'OK') return refused(0, tree.reason);

  const sent = await grades.set(pilot, itemId, { grade, notes, gradedBy });
  if (!sent.ok) return sent;

  const { modules, itemOwner } = skillsCore.buildIndex(tree.value);
  const moduleId = itemOwner[itemId] || itemId;
  const items = (modules[moduleId] && modules[moduleId].gradingItems) || [];
  const graded = await grades.forPilot(pilot);
  if (graded.state !== 'OK') return refused(0, graded.reason);
  if (!items.every(item => graded.value[item.id])) return done({ grade: sent.result, closed: [] });

  const closed = await gradingRequests.closeFor(pilot, moduleId);
  return closed.ok ? done({ grade: sent.result, closed: closed.result }) : closed;
}

module.exports = { setGrade };
