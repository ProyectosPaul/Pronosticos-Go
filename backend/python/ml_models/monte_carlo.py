#!/usr/bin/env python3
"""
Monte Carlo Simulator for Parlays and Bankroll Management
=========================================================
Fast vectorized simulations using NumPy for sports betting analysis.

Features:
- Parlay simulation with correlation handling
- Bankroll growth simulation with Kelly strategies
- VaR, max drawdown, ruin probability metrics
- CLI for quick testing
"""

import os
import numpy as np
import json
import sys
import argparse
from typing import List, Dict, Optional, Tuple
from dataclasses import dataclass, asdict
import warnings
warnings.filterwarnings("ignore")


@dataclass
class Bet:
    """Single bet in a parlay"""
    prob: float          # True probability of winning (0-1)
    odds: float          # Decimal odds
    stake_fraction: float = 1.0  # Fraction of unit stake
    name: str = ""       # Optional label
    league: str = ""     # League for correlation


@dataclass
class ParlayResult:
    """Results from parlay Monte Carlo simulation"""
    n_simulations: int
    profit_distribution: List[float]  # All simulation outcomes
    p_profit: float                   # P(profit > 0)
    expected_roi: float               # Expected ROI
    median_profit: float              # Median profit
    max_drawdown: float               # Max drawdown (worst case)
    var_95: float                     # Value at Risk 95%
    var_99: float                     # Value at Risk 99%
    kelly_optimal_stake: float        # Kelly optimal fraction
    sharpe_ratio: float               # Risk-adjusted return
    percentile_5: float               # 5th percentile
    percentile_25: float              # 25th percentile
    percentile_75: float              # 75th percentile
    percentile_95: float              # 95th percentile
    win_rate: float                   # Win rate (all legs hit)
    
    def to_dict(self) -> Dict:
        return asdict(self)


@dataclass
class BankrollResult:
    """Results from bankroll growth simulation"""
    initial_bankroll: float
    n_simulations: int
    weeks: int
    median_final_bankroll: float
    p_ruin: float                    # Probability of ruin (< 10% initial)
    p_double: float                  # Probability of 2x
    p_triple: float                  # Probability of 3x
    percentile_paths: Dict[int, List[float]]  # 10, 25, 50, 75, 90 percentile paths
    expected_final_bankroll: float
    max_drawdown_distribution: List[float]
    kelly_fraction_used: float


class MonteCarloSimulator:
    """
    Vectorized Monte Carlo simulator for sports betting parlays and bankroll management.
    
    Uses NumPy for fast simulations (10k sims < 100ms).
    Supports correlation matrices for same-league legs.
    """
    
    def __init__(self, random_seed: Optional[int] = None):
        """Initialize simulator with optional random seed for reproducibility."""
        if random_seed is not None:
            np.random.seed(random_seed)
        self.rng = np.random.default_rng(random_seed)
    
    def simulate_parlay(
        self,
        bets: List[Dict],
        n_simulations: int = 10000,
        correlation_matrix: Optional[np.ndarray] = None,
        stake: float = 1.0
    ) -> ParlayResult:
        """
        Simulate a parlay (multiple bets that all must win).
        
        Args:
            bets: List of dicts with keys: prob, odds, stake_fraction, name, league
            n_simulations: Number of Monte Carlo simulations
            correlation_matrix: Optional NxN correlation matrix for joint probabilities
            stake: Total stake amount (default 1.0 unit)
        
        Returns:
            ParlayResult with distribution and risk metrics
        """
        n_bets = len(bets)
        if n_bets == 0:
            raise ValueError("At least one bet required")
        
        probs = np.array([b['prob'] for b in bets])
        odds = np.array([b['odds'] for b in bets])
        stake_fractions = np.array([b.get('stake_fraction', 1.0) for b in bets])
        
        # Validate inputs
        if np.any(probs <= 0) or np.any(probs >= 1):
            raise ValueError("Probabilities must be in (0, 1)")
        if np.any(odds <= 1):
            raise ValueError("Odds must be > 1")
        
        # Generate correlated uniform random variables if correlation matrix provided
        if correlation_matrix is not None:
            # Use Cholesky decomposition for correlated normals, then transform to uniform
            try:
                L = np.linalg.cholesky(correlation_matrix)
                z = self.rng.normal(0, 1, size=(n_simulations, n_bets))
                correlated_z = z @ L.T
                # Transform to uniform via normal CDF
                from scipy.stats import norm
                u = norm.cdf(correlated_z)
            except np.linalg.LinAlgError:
                # Fallback to independent if matrix not positive definite
                u = self.rng.random(size=(n_simulations, n_bets))
        else:
            # Independent simulations
            u = self.rng.random(size=(n_simulations, n_bets))
        
        # Determine which bets win in each simulation
        wins = u < probs  # Shape: (n_simulations, n_bets)
        
        # Parlay wins only if ALL legs win
        parlay_wins = np.all(wins, axis=1)
        
        # Calculate profit for each simulation
        # If parlay wins: stake * (product of odds - 1)
        # If parlay loses: -stake
        combined_odds = np.prod(odds)
        profits = np.where(
            parlay_wins,
            stake * (combined_odds - 1),
            -stake
        )
        
        # Calculate metrics
        p_profit = np.mean(profits > 0)
        expected_roi = np.mean(profits) / stake
        median_profit = np.median(profits)
        
        # Max drawdown (worst single outcome)
        max_drawdown = np.min(profits) / stake
        
        # VaR (Value at Risk)
        var_95 = np.percentile(profits, 5) / stake
        var_99 = np.percentile(profits, 1) / stake
        
        # Percentiles
        percentile_5 = np.percentile(profits, 5) / stake
        percentile_25 = np.percentile(profits, 25) / stake
        percentile_75 = np.percentile(profits, 75) / stake
        percentile_95 = np.percentile(profits, 95) / stake
        
        # Win rate (all legs hit)
        win_rate = np.mean(parlay_wins)
        
        # Kelly optimal stake fraction
        # Kelly = (p * b - q) / b where b = odds - 1, p = win_prob, q = 1-p
        parlay_win_prob = np.prod(probs)
        parlay_b = combined_odds - 1
        kelly_fraction = max(0, (parlay_win_prob * parlay_b - (1 - parlay_win_prob)) / parlay_b)
        
        # Sharpe ratio (mean / std of returns)
        returns = profits / stake
        sharpe_ratio = np.mean(returns) / np.std(returns) if np.std(returns) > 0 else 0
        
        return ParlayResult(
            n_simulations=n_simulations,
            profit_distribution=profits.tolist(),
            p_profit=float(p_profit),
            expected_roi=float(expected_roi),
            median_profit=float(median_profit / stake),
            max_drawdown=float(max_drawdown),
            var_95=float(var_95),
            var_99=float(var_99),
            kelly_optimal_stake=float(kelly_fraction),
            sharpe_ratio=float(sharpe_ratio),
            percentile_5=float(percentile_5),
            percentile_25=float(percentile_25),
            percentile_75=float(percentile_75),
            percentile_95=float(percentile_95),
            win_rate=float(win_rate)
        )
    
    def simulate_parlay_with_stakes(
        self,
        bets: List[Dict],
        n_simulations: int = 10000,
        correlation_matrix: Optional[np.ndarray] = None,
        unit_stake: float = 100.0
    ) -> ParlayResult:
        """
        Simulate parlay with individual stake fractions per bet.
        
        Each bet can have different stake_fraction, but parlay still requires all to win.
        The effective odds are the product of (1 + stake_fraction * (odds - 1)).
        """
        n_bets = len(bets)
        probs = np.array([b['prob'] for b in bets])
        odds = np.array([b['odds'] for b in bets])
        stake_fractions = np.array([b.get('stake_fraction', 1.0) for b in bets])
        
        if correlation_matrix is not None:
            try:
                L = np.linalg.cholesky(correlation_matrix)
                z = self.rng.normal(0, 1, size=(n_simulations, n_bets))
                correlated_z = z @ L.T
                from scipy.stats import norm
                u = norm.cdf(correlated_z)
            except np.linalg.LinAlgError:
                u = self.rng.random(size=(n_simulations, n_bets))
        else:
            u = self.rng.random(size=(n_simulations, n_bets))
        
        wins = u < probs
        parlay_wins = np.all(wins, axis=1)
        
        # Calculate combined payout with stake fractions
        # Each leg pays stake_fraction * (odds - 1) profit
        combined_profit_multiplier = np.prod(1 + stake_fractions * (odds - 1))
        
        profits = np.where(
            parlay_wins,
            unit_stake * (combined_profit_multiplier - 1),
            -unit_stake * np.sum(stake_fractions)
        )
        
        p_profit = np.mean(profits > 0)
        expected_roi = np.mean(profits) / (unit_stake * np.sum(stake_fractions))
        median_profit = np.median(profits)
        max_drawdown = np.min(profits) / (unit_stake * np.sum(stake_fractions))
        var_95 = np.percentile(profits, 5) / (unit_stake * np.sum(stake_fractions))
        var_99 = np.percentile(profits, 1) / (unit_stake * np.sum(stake_fractions))
        percentile_5 = np.percentile(profits, 5) / (unit_stake * np.sum(stake_fractions))
        percentile_25 = np.percentile(profits, 25) / (unit_stake * np.sum(stake_fractions))
        percentile_75 = np.percentile(profits, 75) / (unit_stake * np.sum(stake_fractions))
        percentile_95 = np.percentile(profits, 95) / (unit_stake * np.sum(stake_fractions))
        win_rate = np.mean(parlay_wins)
        
        # Kelly for the parlay as a whole
        parlay_win_prob = np.prod(probs)
        parlay_b = combined_profit_multiplier - 1
        kelly_fraction = max(0, (parlay_win_prob * parlay_b - (1 - parlay_win_prob)) / parlay_b)
        
        returns = profits / (unit_stake * np.sum(stake_fractions))
        sharpe_ratio = np.mean(returns) / np.std(returns) if np.std(returns) > 0 else 0
        
        return ParlayResult(
            n_simulations=n_simulations,
            profit_distribution=profits.tolist(),
            p_profit=float(p_profit),
            expected_roi=float(expected_roi),
            median_profit=float(median_profit / (unit_stake * np.sum(stake_fractions))),
            max_drawdown=float(max_drawdown),
            var_95=float(var_95),
            var_99=float(var_99),
            kelly_optimal_stake=float(kelly_fraction),
            sharpe_ratio=float(sharpe_ratio),
            percentile_5=float(percentile_5),
            percentile_25=float(percentile_25),
            percentile_75=float(percentile_75),
            percentile_95=float(percentile_95),
            win_rate=float(win_rate)
        )
    
    def simulate_bankroll(
        self,
        initial_bankroll: float,
        bets_per_week: List[List[Dict]],
        weeks: int,
        strategy: str = 'kelly_fraction',
        kelly_fraction: float = 0.25,
        n_simulations: int = 1000,
        ruin_threshold: float = 0.1
    ) -> BankrollResult:
        """
        Simulate bankroll growth over multiple weeks.
        
        Args:
            initial_bankroll: Starting bankroll
            bets_per_week: List of weekly bet lists (each bet: prob, odds, stake_fraction)
            weeks: Number of weeks to simulate
            strategy: 'kelly_fraction', 'fixed_fraction', 'fixed_unit'
            kelly_fraction: Fraction of Kelly to use (e.g., 0.25 = quarter Kelly)
            n_simulations: Number of Monte Carlo paths
            ruin_threshold: Fraction of initial bankroll considered "ruin"
        
        Returns:
            BankrollResult with growth statistics and percentile paths
        """
        if len(bets_per_week) < weeks:
            # Repeat pattern if not enough weeks provided
            bets_per_week = (bets_per_week * (weeks // len(bets_per_week) + 1))[:weeks]
        
        n_bets_per_week = [len(w) for w in bets_per_week]
        max_bets = max(n_bets_per_week) if n_bets_per_week else 1
        
        # Pre-calculate weekly expected values and variances for vectorization
        weekly_stats = []
        for week_bets in bets_per_week[:weeks]:
            if not week_bets:
                weekly_stats.append({'ev': 0, 'var': 0, 'win_prob': 0, 'odds': 1})
                continue
            
            # Simulate one week's outcome distribution
            probs = np.array([b['prob'] for b in week_bets])
            odds = np.array([b['odds'] for b in week_bets])
            stakes = np.array([b.get('stake_fraction', 1.0) for b in week_bets])
            
            # For each bet, outcome is: win -> stake*(odds-1), lose -> -stake
            # Expected value per unit stake
            ev = np.sum(probs * stakes * (odds - 1) - (1 - probs) * stakes)
            # Variance
            var = np.sum(probs * (stakes * (odds - 1) - ev)**2 + (1 - probs) * (-stakes - ev)**2)
            # Joint win probability (parlay)
            joint_win_prob = np.prod(probs)
            # Combined odds
            combined_odds = np.prod(1 + stakes * (odds - 1))
            
            weekly_stats.append({
                'ev': ev,
                'var': var,
                'win_prob': joint_win_prob,
                'odds': combined_odds,
                'n_bets': len(week_bets)
            })
        
        # Run simulations
        all_paths = np.zeros((n_simulations, weeks + 1))
        all_paths[:, 0] = initial_bankroll
        
        ruin_level = initial_bankroll * ruin_threshold
        
        for sim in range(n_simulations):
            bankroll = initial_bankroll
            for week in range(weeks):
                if bankroll <= ruin_level:
                    # Ruined - stay at ruin level
                    all_paths[sim, week + 1:] = bankroll
                    break
                
                ws = weekly_stats[week]
                
                if strategy == 'kelly_fraction' and ws['win_prob'] > 0 and ws['odds'] > 1:
                    # Kelly stake for this week's parlay
                    b = ws['odds'] - 1
                    p = ws['win_prob']
                    full_kelly = max(0, (p * b - (1 - p)) / b)
                    stake = bankroll * full_kelly * kelly_fraction
                elif strategy == 'fixed_fraction':
                    stake = bankroll * kelly_fraction  # Using kelly_fraction as fixed fraction
                elif strategy == 'fixed_unit':
                    stake = kelly_fraction * initial_bankroll  # Using kelly_fraction as unit size
                else:
                    stake = bankroll * 0.02  # Default 2%
                
                # Simulate week outcome
                u = self.rng.random()
                if u < ws['win_prob']:
                    bankroll += stake * (ws['odds'] - 1)
                else:
                    bankroll -= stake
                
                all_paths[sim, week + 1] = max(bankroll, 0)
        
        # Calculate statistics
        final_bankrolls = all_paths[:, -1]
        median_final = np.median(final_bankrolls)
        expected_final = np.mean(final_bankrolls)
        p_ruin = np.mean(final_bankrolls <= ruin_level)
        p_double = np.mean(final_bankrolls >= 2 * initial_bankroll)
        p_triple = np.mean(final_bankrolls >= 3 * initial_bankroll)
        
        # Percentile paths (10, 25, 50, 75, 90)
        percentiles = [10, 25, 50, 75, 90]
        percentile_paths = {}
        for p in percentiles:
            idx = int(n_simulations * p / 100)
            # Sort by final bankroll and pick the path at this percentile
            sorted_indices = np.argsort(final_bankrolls)
            percentile_paths[p] = all_paths[sorted_indices[idx]].tolist()
        
        # Max drawdown distribution
        max_drawdowns = []
        for sim in range(n_simulations):
            path = all_paths[sim]
            peak = np.maximum.accumulate(path)
            drawdown = (peak - path) / peak
            max_drawdowns.append(np.max(drawdown))
        
        return BankrollResult(
            initial_bankroll=initial_bankroll,
            n_simulations=n_simulations,
            weeks=weeks,
            median_final_bankroll=float(median_final),
            p_ruin=float(p_ruin),
            p_double=float(p_double),
            p_triple=float(p_triple),
            percentile_paths=percentile_paths,
            expected_final_bankroll=float(expected_final),
            max_drawdown_distribution=max_drawdowns,
            kelly_fraction_used=kelly_fraction
        )
    
    def calculate_correlation_matrix(
        self,
        bets: List[Dict],
        league_correlations: Optional[Dict[str, float]] = None
    ) -> np.ndarray:
        """
        Calculate correlation matrix for bets based on shared leagues.
        
        Args:
            bets: List of bet dicts with 'league' key
            league_correlations: Dict mapping league -> correlation (default 0.3)
        
        Returns:
            NxN correlation matrix
        """
        n = len(bets)
        corr = np.eye(n)
        
        if league_correlations is None:
            league_correlations = {
                'premier_league': 0.25,
                'la_liga': 0.25,
                'bundesliga': 0.25,
                'serie_a': 0.25,
                'ligue_1': 0.25,
                'champions_league': 0.30,
                'default': 0.20
            }
        
        default_corr = league_correlations.get('default', 0.20)
        
        for i in range(n):
            for j in range(i + 1, n):
                league_i = bets[i].get('league', '').lower()
                league_j = bets[j].get('league', '').lower()
                
                if league_i and league_i == league_j:
                    # Same league - use league-specific correlation
                    corr_val = league_correlations.get(league_i, default_corr)
                    corr[i, j] = corr_val
                    corr[j, i] = corr_val
        
        # Ensure positive semi-definite by clipping eigenvalues
        eigenvals, eigenvecs = np.linalg.eigh(corr)
        eigenvals = np.maximum(eigenvals, 1e-8)
        corr = eigenvecs @ np.diag(eigenvals) @ eigenvecs.T
        
        # Renormalize diagonal to 1
        d = np.sqrt(np.diag(corr))
        corr = corr / np.outer(d, d)
        
        return corr


# =============================================================================
# CLI Interface
# =============================================================================

def parse_parlay_string(parlay_str: str) -> List[Dict]:
    """Parse parlay string like '1.85,0.55|2.10,0.48|1.95,0.52'"""
    bets = []
    for leg in parlay_str.split('|'):
        parts = leg.split(',')
        if len(parts) >= 2:
            odds = float(parts[0])
            prob = float(parts[1])
            stake_fraction = float(parts[2]) if len(parts) > 2 else 1.0
            league = parts[3] if len(parts) > 3 else ''
            bets.append({
                'odds': odds,
                'prob': prob,
                'stake_fraction': stake_fraction,
                'league': league
            })
    return bets


def main():
    parser = argparse.ArgumentParser(description='Monte Carlo Simulator for Parlays')
    parser.add_argument('--parlay', type=str, required=True,
                       help='Parlay string: "odds,prob|odds,prob|..." e.g. "1.85,0.55|2.10,0.48"')
    parser.add_argument('--sims', type=int, default=10000, help='Number of simulations')
    parser.add_argument('--stake', type=float, default=100.0, help='Stake amount')
    parser.add_argument('--correlation', type=float, default=0.0, help='Correlation between legs (0-1)')
    parser.add_argument('--seed', type=int, default=None, help='Random seed')
    parser.add_argument('--bankroll', action='store_true', help='Run bankroll simulation instead')
    parser.add_argument('--weeks', type=int, default=52, help='Weeks for bankroll sim')
    parser.add_argument('--kelly-fraction', type=float, default=0.25, help='Kelly fraction')
    parser.add_argument('--output', type=str, default=None, help='Output JSON file')
    parser.add_argument('--bankroll-config', type=str, default=None, help='Path to bankroll config JSON')
    
    args = parser.parse_args()
    
    sim = MonteCarloSimulator(random_seed=args.seed)
    
    if args.bankroll:
        # Bankroll simulation - read config from file or env
        bets_per_week = None
        weeks = args.weeks
        strategy = 'kelly_fraction'
        kelly_fraction = args.kelly_fraction
        initial_bankroll = args.stake * 100
        n_simulations = args.sims
        
        config_path = args.bankroll_config or os.environ.get('BANKROLL_CONFIG')
        if config_path and os.path.exists(config_path):
            with open(config_path, 'r') as f:
                config = json.load(f)
            bets_per_week = config.get('bets_per_week')
            weeks = config.get('weeks', weeks)
            strategy = config.get('strategy', strategy)
            kelly_fraction = config.get('kelly_fraction', kelly_fraction)
        
        if not bets_per_week:
            # Fallback: repeat same parlay each week
            bets = parse_parlay_string(args.parlay)
            bets_per_week = [bets] * weeks
        
        result = sim.simulate_bankroll(
            initial_bankroll=initial_bankroll,
            bets_per_week=bets_per_week,
            weeks=weeks,
            strategy=strategy,
            kelly_fraction=kelly_fraction,
            n_simulations=n_simulations
        )
        
        output = {
            'type': 'bankroll',
            'initial_bankroll': result.initial_bankroll,
            'weeks': result.weeks,
            'median_final_bankroll': result.median_final_bankroll,
            'p_ruin': result.p_ruin,
            'p_double': result.p_double,
            'p_triple': result.p_triple,
            'expected_final_bankroll': result.expected_final_bankroll,
            'kelly_fraction_used': result.kelly_fraction_used,
            'percentile_paths': result.percentile_paths,
            'max_drawdown_distribution': result.max_drawdown_distribution
        }
    else:
        # Single parlay simulation
        bets = parse_parlay_string(args.parlay)
        
        # Build correlation matrix if specified
        corr_matrix = None
        if args.correlation > 0:
            n = len(bets)
            corr_matrix = np.eye(n)
            for i in range(n):
                for j in range(i + 1, n):
                    corr_matrix[i, j] = args.correlation
                    corr_matrix[j, i] = args.correlation
        
        result = sim.simulate_parlay(bets, n_simulations=args.sims, correlation_matrix=corr_matrix, stake=args.stake)
        output = result.to_dict()
        output['type'] = 'parlay'
        output['input_bets'] = bets
    
    if args.output:
        with open(args.output, 'w') as f:
            json.dump(output, f, indent=2)
        print(f"Results saved to {args.output}")
    else:
        print(json.dumps(output, indent=2))


if __name__ == '__main__':
    main()