import { strikeTotals, resolveAthleticsStandings, type GameSession, type PlayerSession } from "@quizstrike/shared";

export const getZombieCounts = (players: PlayerSession[]) => ({
  humans: players.filter((player) => player.role !== "zombie").length,
  zombies: players.filter((player) => player.role === "zombie").length
});

const getTeamTotals = (players: PlayerSession[]) => ({
  blue: players.filter((player) => player.team === "blue").reduce((total, player) => total + player.score, 0),
  red: players.filter((player) => player.team === "red").reduce((total, player) => total + player.score, 0)
});

export const getModeScoreSummary = (session: GameSession) => {
  if (session.settings.gameMode === "athletics") {
    const standings = resolveAthleticsStandings(session.players);
    const finished = standings.filter((standing) => standing.status === "finished").length;
    const dnfs = standings.filter((standing) => standing.status === "dnf").length;
    return `${finished} finished · ${dnfs} DNF`;
  }
  if (session.settings.gameMode === "zombie") {
    const { humans, zombies } = getZombieCounts(session.players);
    return `Humans ${humans} – Zombies ${zombies}`;
  }
  const totals = session.settings.gameMode === "classic" ? strikeTotals(session.players) : getTeamTotals(session.players);
  return `Blue ${totals.blue} – Red ${totals.red}`;
};

export const getSessionResultText = (session: GameSession) => {
  if (session.settings.gameMode === "athletics") {
    const standings = resolveAthleticsStandings(session.players);
    const winner = standings.find((standing) => standing.status === "finished");
    const winnerName = winner ? session.players.find((player) => player.id === winner.playerId)?.nickname : undefined;
    if ((session.athletics?.mode ?? session.settings.athleticsMode) === "zeus") {
      return winnerName ? `${winnerName} reached the summit and defeated Zeus.` : "The climb ended before anyone defeated Zeus.";
    }
    return winnerName ? `${winnerName} crossed the finish line first.` : "The race ended before anyone crossed the finish line.";
  }
  if (session.settings.gameMode === "zombie") {
    const authoritativeEndMessage = session.events?.find((event) => event.type === "end")?.message;
    if (authoritativeEndMessage) return authoritativeEndMessage;
    return getZombieCounts(session.players).humans > 0
      ? "Humans survived until time expired."
      : "Zombies converted everyone.";
  }
  if (session.settings.gameMode === "classic" && session.roundWins) {
    const {blue, red} = session.roundWins;
    const result = blue === red ? "Match tied" : blue > red ? "Blue wins" : "Red wins";
    return `${result} · Blue ${blue} – Red ${red} rounds`;
  }
  const totals = getTeamTotals(session.players);
  return totals.blue === totals.red
    ? "The teams finished tied."
    : `${totals.blue > totals.red ? "Blue" : "Red"} Team won the round.`;
};

export const getReadyRoomTitle = (session: GameSession, player: PlayerSession) =>
  session.settings.gameMode === "zombie"
    ? "Zombie Survival Ready Room"
    : session.settings.gameMode === "athletics"
      ? "Athletics Race Ready Room"
    : `${player.team === "blue" ? "Blue Team" : "Red Team"} Ready Room`;
