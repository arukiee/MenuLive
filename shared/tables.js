export function validTable(value, limit) {
  return typeof value === 'string' && /^[1-9][0-9]*$/.test(value) &&
    Number.isSafeInteger(Number(value)) && (limit == null || Number(value) <= limit);
}

export function tableHint(limit) {
  return limit === 1 ? 'Only table 1 is available.' : limit
    ? 'Enter a table number from 1 to ' + limit + '.'
    : 'Enter a whole table number starting at 1.';
}
