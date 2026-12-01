import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { finalize, forkJoin, timeout } from 'rxjs';
import { I18nService } from '../shared/i18n/i18n.service';
import { TranslationKey } from '../shared/i18n/translations';
import { Match, MatchStatus, Standing, Team, Tournament } from '../shared/voley';
import { VoleyService } from '../shared/voley.service';

/** Fila de la tabla ya preparada para mostrar (posición, nombre y diferencia de sets). */
export interface StandingRow extends Standing {
  position: number;
  teamName: string;
  setDifference: number;
}

/** Partidos terminados agrupados por fecha (ronda). */
export interface RoundResults {
  round: number;
  matches: { home: string; away: string; homeScore: number; awayScore: number }[];
}

@Component({
  selector: 'app-standings-list',
  standalone: true,
  imports: [RouterLink, MatProgressSpinnerModule],
  templateUrl: './standings-list.html',
  styleUrl: './standings-list.css',
})
export class StandingsList implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly voleyService = inject(VoleyService);
  readonly i18n = inject(I18nService);
  readonly currentYear = new Date().getFullYear();

  readonly tournamentId = signal<string | null>(null);
  readonly tournament = signal<Tournament | null>(null);
  readonly standings = signal<Standing[]>([]);
  readonly teams = signal<Team[]>([]);
  readonly matches = signal<Match[]>([]);
  readonly loading = signal(false);
  readonly errorMessage = signal<TranslationKey | null>(null);

  /** true cuando el torneo ya terminó: se muestran campeón y podio. */
  readonly isFinished = computed(() => this.tournament()?.status === 'finished');

  /** Tabla ordenada: puntos → partidos ganados → diferencia de sets → sets ganados. */
  readonly rows = computed<StandingRow[]>(() =>
    [...this.standings()]
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.wins - a.wins ||
          b.setsWon - b.setsLost - (a.setsWon - a.setsLost) ||
          b.setsWon - a.setsWon,
      )
      .map((standing, index) => ({
        ...standing,
        position: index + 1,
        teamName: this.getTeamName(standing.teamId),
        setDifference: standing.setsWon - standing.setsLost,
      })),
  );

  readonly podium = computed(() => this.rows().slice(0, 3));

  /** Resultados de los partidos terminados, agrupados por fecha. */
  readonly results = computed<RoundResults[]>(() => {
    const byRound = new Map<number, RoundResults>();

    for (const match of this.matches()) {
      if (
        match.status !== MatchStatus.Finished ||
        match.homeScore === null ||
        match.awayScore === null
      ) {
        continue;
      }

      const group = byRound.get(match.round) ?? { round: match.round, matches: [] };
      group.matches.push({
        home: this.getTeamName(match.homeTeamId),
        away: this.getTeamName(match.awayTeamId),
        homeScore: match.homeScore,
        awayScore: match.awayScore,
      });
      byRound.set(match.round, group);
    }

    return [...byRound.values()].sort((a, b) => a.round - b.round);
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('tournamentId');
    this.tournamentId.set(id);

    if (id) {
      this.loadData(id);
    } else {
      this.errorMessage.set('No se ha especificado un torneo.');
    }
  }

  onLanguageChange(event: Event): void {
    const target = event.target;

    if (target instanceof HTMLSelectElement) {
      this.i18n.setLanguage(target.value);
    }
  }

  /** Pide todo en paralelo y espera a que lleguen las cuatro respuestas. */
  private loadData(tournamentId: string): void {
    this.loading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      tournament: this.voleyService.getTournament(tournamentId),
      teams: this.voleyService.getTeams(),
      standings: this.voleyService.getStandings(tournamentId),
      matches: this.voleyService.getMatchesByTournament(tournamentId),
    })
      .pipe(
        timeout({ first: 15000 }),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ tournament, teams, standings, matches }) => {
          this.tournament.set(tournament);
          this.teams.set(teams);
          this.standings.set(standings);
          this.matches.set(matches);
        },
        error: () => this.errorMessage.set('No se pudieron cargar las posiciones.'),
      });
  }

  private getTeamName(teamId: string): string {
    return this.teams().find((team) => team.id === teamId)?.name ?? this.i18n.t('Equipo desconocido');
  }

  formatDifference(value: number): string {
    return value > 0 ? `+${value}` : `${value}`;
  }
}