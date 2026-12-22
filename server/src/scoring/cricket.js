export const teams = [
  { name: 'India', players: ['Vaibhav Sooryavanshi', 'Abhishek Sharma', 'Sanju Samson', 'Shreyas Iyer', 'Ishan Kishan', 'Tilak Varma', 'Shivam Dube', 'Axar Patel', 'Washington Sundar', 'Ravi Bishnoi', 'Jasprit Bumrah'] },
  { name: 'Pakistan', players: ['Sahibzada Farhan', 'Maaz Sadaqat', 'Usman Khan', 'Hasan Nawaz', 'Saim Ayub', 'Abdul Samad', 'Saad Masood', 'Arafat Minhas', 'Ahmed Daniyal', 'Abrar Ahmed', 'Sufyan Moqim'] }
];

export function initialState(round = 1) {
  return { rosterVersion: 2, round, innings: 1, runs: 0, wickets: 0, legal: 0, striker: 0, nonStriker: 1, target: null, finished: false };
}

// A delivery contains bat runs and, optionally, one wide or no-ball penalty.
export function applyDelivery(previous, delivery) {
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
  const batter = teams[batting].players[state.striker];
  const bowler = teams[1 - batting].players[7 + ((over - 1) % 4)];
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
    runs === 4 ? 'Four runs!' : runs === 6 ? 'Six runs!' : runs === 0 ? 'Dot ball.' : runs + ' run(s).';
  return { state, event: { innings, over, ball, batter, bowler, runs, extras, extraType, isWicket,
    score, legalBalls: state.legal, runRate: state.legal ? Number((state.runs * 6 / state.legal).toFixed(2)) : 0,
    inningsEnded: ended, commentary } };
}

export function nextState(state) {
  if (!state.finished) return state;
  if (state.innings === 1) return { ...initialState(state.round), innings: 2, target: state.runs + 1 };
  return initialState(state.round + 1);
}
