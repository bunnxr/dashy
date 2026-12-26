// Lines from the history. `series` lists names, where * stands for anything: ['node/*/cpu'].
export const ranged = true;
export const home = true;
export const every = (range) => ({ hour: 10, day: 60 })[range] ?? 300;
export const load = async ({ graph }, { series }, range) => ({ range, lines: graph(series, range) });
