export const teams = [
  { name: 'India', players: ['Vaibhav Sooryavanshi', 'Abhishek Sharma', 'Sanju Samson', 'Shreyas Iyer', 'Ishan Kishan', 'Tilak Varma', 'Shivam Dube', 'Axar Patel', 'Washington Sundar', 'Ravi Bishnoi', 'Jasprit Bumrah'] },
  { name: 'Pakistan', players: ['Sahibzada Farhan', 'Maaz Sadaqat', 'Usman Khan', 'Hasan Nawaz', 'Saim Ayub', 'Abdul Samad', 'Saad Masood', 'Arafat Minhas', 'Ahmed Daniyal', 'Abrar Ahmed', 'Sufyan Moqim'] }
];

export const fixtures = {
  demo: teams,
  'match-2': [{ name: 'Australia', players: ['Travis Head', 'Matt Short', 'Mitchell Marsh', 'Glenn Maxwell', 'Josh Inglis', 'Tim David', 'Marcus Stoinis', 'Sean Abbott', 'Nathan Ellis', 'Adam Zampa', 'Josh Hazlewood'] },
    { name: 'England', players: ['Phil Salt', 'Jos Buttler', 'Jacob Bethell', 'Harry Brook', 'Tom Banton', 'Sam Curran', 'Will Jacks', 'Jamie Overton', 'Jofra Archer', 'Adil Rashid', 'Luke Wood'] }],
  'match-3': [{ name: 'South Africa', players: ['Quinton de Kock', 'Aiden Markram', 'Ryan Rickelton', 'Dewald Brevis', 'David Miller', 'Tristan Stubbs', 'Marco Jansen', 'Corbin Bosch', 'Kagiso Rabada', 'Keshav Maharaj', 'Lungi Ngidi'] },
    { name: 'New Zealand', players: ['Tim Seifert', 'Finn Allen', 'Rachin Ravindra', 'Glenn Phillips', 'Mark Chapman', 'Daryl Mitchell', 'Mitchell Santner', 'James Neesham', 'Matt Henry', 'Ish Sodhi', 'Lockie Ferguson'] }],
  'match-4': [{ name: 'West Indies', players: ['Brandon King', 'Shai Hope', 'Shimron Hetmyer', 'Rovman Powell', 'Sherfane Rutherford', 'Roston Chase', 'Jason Holder', 'Romario Shepherd', 'Akeal Hosein', 'Gudakesh Motie', 'Shamar Joseph'] },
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
  return { rosterVersion: 2, round, innings: 1, runs: 0, wickets: 0, legal: 0, striker: 0, nonStriker: 1, target: null, finished: false, freeHit: false };
}

// Lines use only the delivery's own facts: no invented shots, fielders or figures.
const lines = {
  W: ['OUT! {bo} gets rid of {ba}.', 'Gone! {ba} has to walk back.', '{bo} strikes, and {ba} is out.', 'Big wicket for {bo}!', 'That is the end of {ba}.'],
  wide: ['Wide from {bo}.', '{bo} strays too far. Wide called.', 'A free run: wide ball.', 'The line is off, and that is a wide.'],
  'no-ball': ['No-ball from {bo}.', '{bo} oversteps the mark. No-ball.', 'An extra run as the umpire calls no-ball.'],
  0: ['Dot ball. {bo} keeps it tight.', 'No run for {ba}.', '{ba} cannot get it away.', 'Nothing off that one.', 'Good ball from {bo}, no run.', 'Pressure builds with a dot.'],
  1: ['{ba} takes a single.', 'One run, and the strike changes.', 'Just a single off {bo}.', '{ba} keeps the board moving.', 'Quick single taken.'],
  2: ['Two runs for {ba}.', 'They come back for the second.', 'Good running, two more.', '{ba} picks up a couple.'],
  3: ['Three runs! Excellent running.', '{ba} collects three.', 'They push hard and get three.'],
  4: ['FOUR! {ba} finds the boundary.', 'Four more for {ba}!', '{bo} is sent to the rope.', 'Boundary! {ba} is on the attack.', 'That races away for four.'],
  5: ['Five runs off that ball!', '{ba} picks up five.'],
  6: ['SIX! {ba} clears the rope.', 'That is huge from {ba}!', '{bo} goes the distance. Six!', 'Maximum! {ba} is in the mood.', 'Into the crowd for six.']
};
function describe({ batter, bowler, runs, extraType, isWicket }, pick) {
  const options = lines[isWicket ? 'W' : extraType ?? runs];
  return options[pick % options.length].replace('{ba}', batter).replace('{bo}', bowler);
}

// A delivery contains bat runs and, optionally, one wide or no-ball penalty.
export function applyDelivery(previous, delivery, sides = teams) {
  const state = { ...previous };
  const { runs = 0, extraType = null, isWicket = false } = delivery;
  if (state.finished || !Number.isInteger(runs) || runs < 0 || runs > 6 ||
      ![null, 'wide', 'no-ball'].includes(extraType) || (extraType && isWicket) ||
      (extraType === 'wide' && runs !== 0) || (state.freeHit && isWicket)) throw new Error('Invalid delivery');
  const extras = extraType ? 1 : 0;
  const innings = state.innings;
  const over = Math.floor(state.legal / 6) + 1;
  const ball = state.legal % 6 + 1;
  const batting = innings - 1;
  const batter = sides[batting].players[state.striker];
  const bowler = sides[1 - batting].players[6 + ((over - 1) % 5)];
  state.runs += runs + extras;
  // A no-ball earns a free hit, and a wide does not use it up.
  state.freeHit = extraType === 'no-ball' || (extraType === 'wide' && !!state.freeHit);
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
  const commentary = describe({ batter, bowler, runs, extraType, isWicket }, state.legal * 5 + state.runs + over);
  return { state, event: { innings, over, ball, batter, bowler, runs, extras, extraType, isWicket,
    score, legalBalls: state.legal, runRate: state.legal ? Number((state.runs * 6 / state.legal).toFixed(2)) : 0,
    inningsEnded: ended, commentary } };
}

export function nextState(state) {
  if (!state.finished) return state;
  if (state.innings === 1) return { ...initialState(state.round), innings: 2, target: state.runs + 1, teams: state.teams, matchNo: state.matchNo };
  return initialState(state.round + 1);
}
