export const periods = [
  { name: 'Breakfast', start: 7, end: 11, label: '7 am – 11 am' },
  { name: 'Lunch', start: 11, end: 16, label: '11 am – 4 pm' },
  { name: 'Dinner', start: 16, end: 24, label: '4 pm – midnight' },
];

export function serviceAt(now = Date.now()) {
  const india = new Date(now + 330 * 60000);
  const hour = india.getUTCHours();
  const meal = periods.find(p => hour >= p.start && hour < p.end);
  const next = meal?.end ?? periods[0].start;
  const refreshIn = india.setUTCHours(next, 0, 0, 0) - (now + 330 * 60000);
  return { name: meal?.name ?? 'All day', label: meal?.label ?? 'Breakfast starts at 7 am', refreshIn };
}

export function inService(dish, service) {
  return !dish.meals?.length || dish.meals.includes(service.name);
}

export function currentMenu(menu) {
  const service = serviceAt();
  const dishes = menu.dishes.filter(dish => inService(dish, service));
  const categories = menu.categories.filter(category => dishes.some(d => d.category === category));
  return { ...menu, service, dishes, categories };
}
