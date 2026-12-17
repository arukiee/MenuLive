// Served read-only at /m/olive-table. New owners may opt into a copy of these dishes.
export const sample = {
  slug: 'olive-table', name: 'The Olive Table', tagline: 'Italian kitchen & bar',
  location: 'Indiranagar, Bengaluru', offer: '', logo: '', cover: '',
  categories: ['Starters', 'Mains', 'Pizza', 'Pasta', 'Drinks', 'Desserts'],
  dishes: [
    ['Heirloom Burrata', 'Starters', 395, true, 'Creamy burrata, heirloom tomatoes, fresh basil and extra virgin olive oil.'],
    ['Basil Pesto Rigatoni', 'Pasta', 445, true, 'House-made basil pesto, toasted pine nuts and shaved vegetarian hard cheese.'],
    ['Margherita Pizza', 'Pizza', 495, true, 'Wood-fired sourdough, San Marzano tomatoes, fresh mozzarella and basil.'],
    ['Truffle Bruschetta', 'Starters', 315, true, 'Sautéed wild mushrooms, shaved truffle and thyme on grilled sourdough.'],
    ['Lemon Herb Chicken', 'Mains', 545, false, 'Rosemary grilled chicken with roasted potatoes and caramelised lemon.'],
    ['Spaghetti Bolognese', 'Pasta', 465, false, 'Spaghetti tossed with slow-cooked beef ragù, tomatoes and parmesan.'],
    ['Blood Orange Spritz', 'Drinks', 245, true, 'Blood orange, sparkling water and citrus over ice. Alcohol-free.'],
    ['Classic Tiramisu', 'Desserts', 325, false, 'Espresso-soaked ladyfingers, whipped mascarpone and dark cocoa. Contains egg.'],
    ['Pistachio Gelato', 'Desserts', 265, true, 'Eggless gelato with Sicilian pistachios and roasted pistachio crumble.'],
  ].map(([name, category, price, veg, description], i) => ({
    id: String(i + 1).padStart(24, '0'), image: 'tile:' + i, name, category, price, description, veg,
    available: true, featured: i < 3,
  })),
};
