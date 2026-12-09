export function sortTasksByPriority(tasks, sortOrder) {
  const priorityRank = { High: 3, Medium: 2, Low: 1 };
  const direction = sortOrder.startsWith('-') ? -1 : 1;
  return tasks.sort((a, b) => direction * (priorityRank[b.priority] - priorityRank[a.priority]));
}
