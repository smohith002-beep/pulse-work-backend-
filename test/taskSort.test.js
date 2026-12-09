import test from 'node:test';
import assert from 'node:assert/strict';
import { sortTasksByPriority } from '../src/utils/taskSort.js';

test('priority sorting orders tasks from high to low by default', () => {
  const tasks = [{ priority: 'Low' }, { priority: 'High' }, { priority: 'Medium' }];
  assert.deepEqual(sortTasksByPriority(tasks, 'priority').map(task => task.priority), ['High', 'Medium', 'Low']);
});

test('reverse priority sorting orders tasks from low to high', () => {
  const tasks = [{ priority: 'Low' }, { priority: 'High' }, { priority: 'Medium' }];
  assert.deepEqual(sortTasksByPriority(tasks, '-priority').map(task => task.priority), ['Low', 'Medium', 'High']);
});
