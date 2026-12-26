// Venues of the 2026 T20 World Cup, rotated by match number for this simulation.
const venues = ['Narendra Modi Stadium, Ahmedabad', 'Wankhede Stadium, Mumbai', 'Eden Gardens, Kolkata',
  'MA Chidambaram Stadium, Chennai', 'Arun Jaitley Stadium, Delhi', 'R. Premadasa Stadium, Colombo',
  'Sinhalese Sports Club, Colombo', 'Pallekele Stadium, Kandy'];
export const venueFor = matchNo => venues[((matchNo || 1) - 1) % venues.length];
