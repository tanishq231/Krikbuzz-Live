export const teams = [
  { name: 'India', players: ['Vaibhav Sooryavanshi', 'Abhishek Sharma', 'Sanju Samson', 'Shreyas Iyer', 'Ishan Kishan', 'Tilak Varma', 'Shivam Dube', 'Axar Patel', 'Washington Sundar', 'Ravi Bishnoi', 'Jasprit Bumrah'] },
  { name: 'Pakistan', players: ['Sahibzada Farhan', 'Maaz Sadaqat', 'Usman Khan', 'Hasan Nawaz', 'Saim Ayub', 'Abdul Samad', 'Saad Masood', 'Arafat Minhas', 'Ahmed Daniyal', 'Abrar Ahmed', 'Sufyan Moqim'] }
];

export const fixtures = {
  demo: teams,
  'aus-eng': [{ name: 'Australia', players: ['Travis Head', 'Matt Short', 'Mitchell Marsh', 'Glenn Maxwell', 'Josh Inglis', 'Tim David', 'Marcus Stoinis', 'Sean Abbott', 'Nathan Ellis', 'Adam Zampa', 'Josh Hazlewood'] },
    { name: 'England', players: ['Phil Salt', 'Jos Buttler', 'Jacob Bethell', 'Harry Brook', 'Tom Banton', 'Sam Curran', 'Will Jacks', 'Jamie Overton', 'Jofra Archer', 'Adil Rashid', 'Luke Wood'] }],
  'rsa-nz': [{ name: 'South Africa', players: ['Quinton de Kock', 'Aiden Markram', 'Ryan Rickelton', 'Dewald Brevis', 'David Miller', 'Tristan Stubbs', 'Marco Jansen', 'Corbin Bosch', 'Kagiso Rabada', 'Keshav Maharaj', 'Lungi Ngidi'] },
    { name: 'New Zealand', players: ['Tim Seifert', 'Finn Allen', 'Rachin Ravindra', 'Glenn Phillips', 'Mark Chapman', 'Daryl Mitchell', 'Mitchell Santner', 'James Neesham', 'Matt Henry', 'Ish Sodhi', 'Lockie Ferguson'] }],
  'wi-sl': [{ name: 'West Indies', players: ['Brandon King', 'Shai Hope', 'Shimron Hetmyer', 'Rovman Powell', 'Sherfane Rutherford', 'Roston Chase', 'Jason Holder', 'Romario Shepherd', 'Akeal Hosein', 'Gudakesh Motie', 'Shamar Joseph'] },
    { name: 'Sri Lanka', players: ['Pathum Nissanka', 'Kusal Mendis', 'Kusal Perera', 'Charith Asalanka', 'Kamindu Mendis', 'Dasun Shanaka', 'Wanindu Hasaranga', 'Dunith Wellalage', 'Maheesh Theekshana', 'Dushmantha Chameera', 'Matheesha Pathirana'] }],
};
export const teamsFor = id => fixtures[id] ?? teams;
export const squads = [...Object.values(fixtures).flat(),
  { name: 'Bangladesh', players: ['Tanzid Hasan', 'Parvez Hossain', 'Litton Das', 'Towhid Hridoy', 'Jaker Ali', 'Shamim Hossain', 'Mahedi Hasan', 'Rishad Hossain', 'Taskin Ahmed', 'Mustafizur Rahman', 'Tanzim Hasan'] },
  { name: 'Afghanistan', players: ['Rahmanullah Gurbaz', 'Ibrahim Zadran', 'Sediqullah Atal', 'Darwish Rasooli', 'Azmatullah Omarzai', 'Gulbadin Naib', 'Mohammad Nabi', 'Rashid Khan', 'Noor Ahmad', 'Mujeeb Ur Rahman', 'Fazalhaq Farooqi'] },
  { name: 'Ireland', players: ['Paul Stirling', 'Ross Adair', 'Harry Tector', 'Lorcan Tucker', 'Curtis Campher', 'George Dockrell', 'Gareth Delany', 'Mark Adair', 'Barry McCarthy', 'Joshua Little', 'Craig Young'] },
  { name: 'Zimbabwe', players: ['Brian Bennett', 'Tadiwanashe Marumani', 'Dion Myers', 'Sikandar Raza', 'Ryan Burl', 'Tony Munyonga', 'Tashinga Musekiwa', 'Wellington Masakadza', 'Brad Evans', 'Richard Ngarava', 'Blessing Muzarabani'] },
];
export const namesFor = id => teamsFor(id).map(team => team.name);
export const sidesOf = names => names.map(name => squads.find(team => team.name === name));

export function initialState(round = 1) {
  return { rosterVersion: 2, round, innings: 1, runs: 0, wickets: 0, legal: 0, striker: 0, nonStriker: 1, target: null, finished: false };
}

// A delivery contains bat runs and, optionally, one wide or no-ball penalty.
export function applyDelivery(previous, delivery, sides = teams) {
  const state = { ...previous };
  const { runs = 0, extraType = null, isWicket = false } = delivery;
  if (state.finished || !Number.isInteger(runs) || runs < 0 || runs > 6 ||
      ![null, 'wide', 'no-ball'].includes(extraType) || (extraType && isWicket) ||
      (extraType === 'wide' && runs !== 0)) throw new Error('Invalid delivery');
  const extras = extraType ? 1 : 0;
  const innings = state.innings;
  const over = Math.floor(state.legal / 6) + 1;
  const ball = state.legal % 6 + 1;
  const batting = innings - 1;
  const batter = sides[batting].players[state.striker];
  const bowler = sides[1 - batting].players[7 + ((over - 1) % 4)];
  state.runs += runs + extras;
  if (!extraType) state.legal++;
  if (runs % 2) [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  if (isWicket) {
    state.wickets++;
    state.striker = state.wickets + 1;
  }
  if (!extraType && state.legal % 6 === 0)
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  const score = { runs: state.runs, wickets: state.wickets };
  const ended = state.wickets >= 10 || state.legal >= 120 ||
    (innings === 2 && state.runs >= state.target);
  if (ended) state.finished = true;
  const commentary = isWicket ? 'Wicket falls!' : extraType ? extraType + ' called.' :
    runs === 4 ? 'Four runs!' : runs === 6 ? 'Six runs!' : runs === 0 ? 'Dot ball.' : runs === 1 ? 'Single taken.' : runs + ' runs.';
  return { state, event: { innings, over, ball, batter, bowler, runs, extras, extraType, isWicket,
    score, legalBalls: state.legal, runRate: state.legal ? Number((state.runs * 6 / state.legal).toFixed(2)) : 0,
    inningsEnded: ended, commentary } };
}

export function nextState(state) {
  if (!state.finished) return state;
  if (state.innings === 1) return { ...initialState(state.round), innings: 2, target: state.runs + 1, teams: state.teams, matchNo: state.matchNo };
  return initialState(state.round + 1);
}
