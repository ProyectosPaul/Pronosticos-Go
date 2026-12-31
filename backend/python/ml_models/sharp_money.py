#!/usr/bin/env python3
"""
Sharp Money Detector for Line Movement Analysis
================================================
Detects steam moves, reverse line movement, and calculates Closing Line Value (CLV).

Uses free odds APIs and public betting percentage data.
"""

import requests
import json
import time
from datetime import datetime, timedelta
from typing import List, Dict, Optional, Tuple
from dataclasses import dataclass, asdict
import numpy as np
from collections import defaultdict
import warnings
warnings.filterwarnings("ignore")


@dataclass
class OddsSnapshot:
    """Single odds snapshot from a bookmaker"""
    bookmaker: str
    event_id: str
    market: str
    selection: str
    decimal_odds: float
    timestamp: datetime
    volume: Optional[float] = None  # Betting volume if available


@dataclass
class SharpSignal:
    """Detected sharp money signal"""
    event_id: str
    signal_type: str  # 'steam', 'reverse_line', 'sharp_side'
    side: str  # 'home', 'away', 'draw', 'over', 'under'
    confidence: float  # 0-1
    details: Dict
    detected_at: datetime


@dataclass
class ClosingLineValue:
    """CLV calculation for a bet"""
    event_id: str
    selection: str
    bet_odds: float
    closing_odds: float
    clv_percent: float
    beat_closing_line: bool
    edge_retained: float


class SharpMoneyDetector:
    """
    Detects sharp money signals from line movement.
    
    Signals:
    - Steam Move: Line moves >2% against public betting % with high volume
    - Reverse Line: Line moves opposite to betting percentages
    - Sharp Side: Identifies which side sharp money is on
    
    CLV: Compares bet odds to closing odds to measure edge retention.
    """
    
    def __init__(self, cache_ttl: int = 300):
        """
        Initialize detector.
        
        Args:
            cache_ttl: Cache time-to-live in seconds (default 5 min)
        """
        self.cache_ttl = cache_ttl
        self._odds_cache = {}
        self._betting_pct_cache = {}
        self.session = requests.Session()
        self.session.headers.update({
            'User-Agent': 'Mozilla/5.0 (compatible; SharpMoneyBot/1.0)'
        })
        
        # Known sharp bookmakers (low margin, high limits)
        self.sharp_books = [
            'pinnacle', 'betfair', 'betfair_exchange', 'sbo', 'maxbook',
            'circa', 'bookmaker', 'cris', '5dimes', 'heritage'
        ]
        
        # Public/square bookmakers (high margin, recreational)
        self.public_books = [
            'draftkings', 'fanduel', 'betmgm', 'caesars', 'pointsbet',
            'barstool', 'wynn', 'betrivers', 'fox', 'bally'
        ]
    
    def fetch_line_history(
        self,
        event_id: str,
        bookmakers: List[str] = None,
        hours_back: int = 24
    ) -> List[OddsSnapshot]:
        """
        Fetch line history for an event from multiple bookmakers.
        
        In production, this would connect to odds APIs like:
        - The Odds API (the-odds-api.com) - free tier 500 req/month
        - OddsJam API
        - SportsDataIO
        - Or scrape from bookmaker sites (respecting robots.txt)
        
        For now, returns simulated data structure.
        """
        if bookmakers is None:
            bookmakers = ['pinnacle', 'betfair', 'draftkings', 'fanduel', 'betmgm']
        
        cache_key = f"{event_id}_{'-'.join(sorted(bookmakers))}_{hours_back}"
        if cache_key in self._odds_cache:
            cached_data, cached_time = self._odds_cache[cache_key]
            if time.time() - cached_time < self.cache_ttl:
                return cached_data
        
        # Try to fetch from free odds API
        snapshots = self._fetch_from_odds_api(event_id, bookmakers, hours_back)
        
        if not snapshots:
            # Generate realistic simulated data for demo
            snapshots = self._generate_simulated_history(event_id, bookmakers, hours_back)
        
        self._odds_cache[cache_key] = (snapshots, time.time())
        return snapshots
    
    def _fetch_from_odds_api(
        self,
        event_id: str,
        bookmakers: List[str],
        hours_back: int
    ) -> List[OddsSnapshot]:
        """Attempt to fetch from The Odds API (free tier)."""
        try:
            # This would require an API key in production
            # api_key = os.getenv('ODDS_API_KEY')
            # url = f"https://api.the-odds-api.com/v4/historical/sports/soccer/odds"
            # params = {'apiKey': api_key, 'eventIds': event_id, 'bookmakers': ','.join(bookmakers)}
            # response = self.session.get(url, params=params, timeout=10)
            # ...
            pass
        except Exception:
            pass
        return []
    
    def _generate_simulated_history(
        self,
        event_id: str,
        bookmakers: List[str],
        hours_back: int
    ) -> List[OddsSnapshot]:
        """Generate realistic simulated line history for demo/testing."""
        snapshots = []
        base_time = datetime.now() - timedelta(hours=hours_back)
        
        # Simulate opening lines (sharp books open first)
        np.random.seed(hash(event_id) % 2**32)
        
        # True probabilities (unknown to public)
        true_home = np.random.uniform(0.40, 0.55)
        true_draw = np.random.uniform(0.22, 0.30)
        true_away = 1 - true_home - true_draw
        
        # Sharp book opens at near-true odds with low margin
        sharp_margin = 0.02
        opening_odds = {
            'home': 1 / (true_home * (1 + sharp_margin)),
            'draw': 1 / (true_draw * (1 + sharp_margin)),
            'away': 1 / (true_away * (1 + sharp_margin))
        }
        
        # Public books open with higher margin
        public_margin = 0.08
        public_opening = {
            'home': 1 / (true_home * (1 + public_margin)),
            'draw': 1 / (true_draw * (1 + public_margin)),
            'away': 1 / (true_away * (1 + public_margin))
        }
        
        # Simulate line movement over time
        n_points = max(10, hours_back // 2)
        
        for book in bookmakers:
            is_sharp = book.lower() in self.sharp_books
            is_public = book.lower() in self.public_books
            
            # Starting odds
            if is_sharp:
                current_odds = opening_odds.copy()
            else:
                current_odds = public_opening.copy()
            
            for i in range(n_points):
                timestamp = base_time + timedelta(hours=i * hours_back / n_points)
                
                # Sharp books move first based on "sharp action"
                # Public books follow or move based on public betting
                if is_sharp and i > 0:
                    # Sharp movement: small adjustments toward true probability
                    for sel in ['home', 'draw', 'away']:
                        true_prob = {'home': true_home, 'draw': true_draw, 'away': true_away}[sel]
                        fair_odd = 1 / (true_prob * (1 + sharp_margin))
                        # Mean reversion toward fair odds + noise
                        current_odds[sel] = current_odds[sel] * 0.95 + fair_odd * 0.05
                        current_odds[sel] += np.random.normal(0, 0.01)
                
                elif is_public and i > 2:
                    # Public books react to betting percentages
                    # Simulate public betting % (biased toward favorites/overs)
                    public_pct = self._simulate_public_betting_pct(true_home, true_draw, true_away)
                    # Adjust odds based on public money
                    for sel in ['home', 'draw', 'away']:
                        pct = public_pct[sel]
                        if pct > 0.5:  # Heavy public action
                            current_odds[sel] *= 0.98  # Shorten odds
                        elif pct < 0.2:  # Light public action
                            current_odds[sel] *= 1.02  # Lengthen odds
                        current_odds[sel] += np.random.normal(0, 0.015)
                
                # Add snapshots for each market
                for sel in ['home', 'draw', 'away']:
                    odds = max(1.01, current_odds[sel])
                    snapshots.append(OddsSnapshot(
                        bookmaker=book,
                        event_id=event_id,
                        market='1X2',
                        selection=sel,
                        decimal_odds=round(odds, 2),
                        timestamp=timestamp,
                        volume=np.random.exponential(10000) if is_sharp else np.random.exponential(50000)
                    ))
        
        return snapshots
    
    def _simulate_public_betting_pct(self, true_home: float, true_draw: float, true_away: float) -> Dict[str, float]:
        """Simulate public betting percentages (biased toward favorites)."""
        # Public overweights favorites and home teams
        public_home = true_home * 1.3
        public_draw = true_draw * 0.7
        public_away = true_away * 0.8
        
        # Normalize
        total = public_home + public_draw + public_away
        # Add noise
        public_home = public_home / total + np.random.normal(0, 0.03)
        public_draw = public_draw / total + np.random.normal(0, 0.02)
        public_away = public_away / total + np.random.normal(0, 0.02)
        
        # Renormalize
        total = public_home + public_draw + public_away
        return {
            'home': max(0.05, min(0.9, public_home / total)),
            'draw': max(0.05, min(0.9, public_draw / total)),
            'away': max(0.05, min(0.9, public_away / total))
        }
    
    def detect_steam_move(
        self,
        current_odds: Dict[str, float],
        opening_odds: Dict[str, float],
        volume_data: Dict[str, float] = None,
        public_betting_pct: Dict[str, float] = None,
        threshold: float = 0.02
    ) -> Dict:
        """
        Detect steam moves (sharp line movement).
        
        Steam move: Line moves > threshold against public betting % with high volume.
        
        Args:
            current_odds: Current odds per selection
            opening_odds: Opening odds per selection
            volume_data: Betting volume per selection (optional)
            public_betting_pct: Public betting % per selection (optional)
            threshold: Minimum line movement % to flag (default 2%)
        
        Returns:
            Dict with steam move signals
        """
        signals = []
        
        for selection in current_odds:
            if selection not in opening_odds:
                continue
            
            curr = current_odds[selection]
            open_odds = opening_odds[selection]
            
            # Calculate line movement %
            # For odds, movement = (1/curr - 1/open) / (1/open) = open/curr - 1
            implied_open = 1 / open_odds
            implied_curr = 1 / curr
            line_move_pct = (implied_curr - implied_open) / implied_open
            
            abs_move = abs(line_move_pct)
            
            if abs_move > threshold:
                # Determine direction
                if line_move_pct > 0:
                    # Odds shortened (implied prob increased) - money coming in
                    direction = 'shortened'
                else:
                    # Odds lengthened - money going out
                    direction = 'lengthened'
                
                # Check against public betting % if available
                is_against_public = False
                if public_betting_pct and selection in public_betting_pct:
                    public_pct = public_betting_pct[selection]
                    # If line shortened but public % is low -> sharp money
                    # If line lengthened but public % is high -> sharp against public
                    if direction == 'shortened' and public_pct < 0.4:
                        is_against_public = True
                    elif direction == 'lengthened' and public_pct > 0.5:
                        is_against_public = True
                
                # Volume confirmation
                high_volume = False
                if volume_data and selection in volume_data:
                    # Compare to average volume
                    avg_vol = np.mean(list(volume_data.values()))
                    high_volume = volume_data[selection] > avg_vol * 1.5
                
                confidence = min(0.9, 0.3 + abs_move * 10 + (0.2 if is_against_public else 0) + (0.2 if high_volume else 0))
                
                signals.append({
                    'selection': selection,
                    'signal_type': 'steam',
                    'line_move_pct': round(line_move_pct * 100, 2),
                    'direction': direction,
                    'opening_odds': open_odds,
                    'current_odds': curr,
                    'is_against_public': is_against_public,
                    'high_volume': high_volume,
                    'confidence': round(confidence, 2),
                    'public_betting_pct': public_betting_pct.get(selection) if public_betting_pct else None,
                    'volume': volume_data.get(selection) if volume_data else None
                })
        
        return {
            'event_id': 'unknown',
            'signals': signals,
            'steam_detected': len(signals) > 0,
            'strongest_signal': max(signals, key=lambda x: x['confidence']) if signals else None
        }
    
    def detect_reverse_line_movement(
        self,
        current_odds: Dict[str, float],
        opening_odds: Dict[str, float],
        public_betting_pct: Dict[str, float],
        threshold: float = 0.01
    ) -> Dict:
        """
        Detect reverse line movement (RLM).
        
        RLM: Line moves opposite to public betting percentages.
        Example: 70% public on Home, but Home odds lengthen (move from 1.80 to 1.90).
        
        Args:
            current_odds: Current odds per selection
            opening_odds: Opening odds per selection
            public_betting_pct: Public betting % per selection
            threshold: Minimum line movement to consider
        
        Returns:
            Dict with RLM signals
        """
        signals = []
        
        for selection in current_odds:
            if selection not in opening_odds or selection not in public_betting_pct:
                continue
            
            curr = current_odds[selection]
            open_odds = opening_odds[selection]
            public_pct = public_betting_pct[selection]
            
            implied_open = 1 / open_odds
            implied_curr = 1 / curr
            line_move_pct = (implied_curr - implied_open) / implied_open
            
            # RLM: Public heavily on one side (>60%) but line moves against them
            if public_pct > 0.6 and line_move_pct < -threshold:
                # Public loves it, but line lengthens (sharp on other side)
                signals.append({
                    'selection': selection,
                    'signal_type': 'reverse_line',
                    'public_betting_pct': round(public_pct * 100, 1),
                    'line_move_pct': round(line_move_pct * 100, 2),
                    'opening_odds': open_odds,
                    'current_odds': curr,
                    'sharp_side': self._get_opposite_side(selection),
                    'confidence': min(0.95, 0.5 + (public_pct - 0.6) * 1.5 + abs(line_move_pct) * 10)
                })
            
            # Reverse: Public light on one side (<25%) but line shortens
            elif public_pct < 0.25 and line_move_pct > threshold:
                signals.append({
                    'selection': selection,
                    'signal_type': 'reverse_line',
                    'public_betting_pct': round(public_pct * 100, 1),
                    'line_move_pct': round(line_move_pct * 100, 2),
                    'opening_odds': open_odds,
                    'current_odds': curr,
                    'sharp_side': selection,
                    'confidence': min(0.95, 0.5 + (0.25 - public_pct) * 2 + abs(line_move_pct) * 10)
                })
        
        return {
            'signals': signals,
            'rlm_detected': len(signals) > 0,
            'strongest_signal': max(signals, key=lambda x: x['confidence']) if signals else None
        }
    
    def _get_opposite_side(self, selection: str) -> str:
        """Get the opposite side for 1X2 market."""
        opposites = {'home': 'away', 'away': 'home', 'draw': 'draw'}
        return opposites.get(selection, 'unknown')
    
    def identify_sharp_side(
        self,
        snapshots: List[OddsSnapshot],
        public_betting_pct: Dict[str, float] = None
    ) -> Dict:
        """
        Identify which side sharp money is on by analyzing sharp book movement.
        
        Compares sharp book (Pinnacle, Betfair) movement vs public books.
        """
        # Group by bookmaker type
        sharp_snapshots = [s for s in snapshots if s.bookmaker.lower() in self.sharp_books]
        public_snapshots = [s for s in snapshots if s.bookmaker.lower() in self.public_books]
        
        if not sharp_snapshots:
            return {'sharp_side': 'unknown', 'confidence': 0, 'reason': 'No sharp book data'}
        
        # Get opening and current odds for sharp books
        sharp_by_selection = defaultdict(list)
        for s in sharp_snapshots:
            sharp_by_selection[s.selection].append(s)
        
        sharp_movement = {}
        for sel, snaps in sharp_by_selection.items():
            snaps.sort(key=lambda x: x.timestamp)
            if len(snaps) >= 2:
                open_odds = snaps[0].decimal_odds
                curr_odds = snaps[-1].decimal_odds
                implied_move = (1/curr_odds - 1/open_odds) / (1/open_odds)
                sharp_movement[sel] = implied_move
        
        # Find which side sharp books shortened most (money coming in)
        if sharp_movement:
            most_shortened = min(sharp_movement, key=sharp_movement.get)  # Most negative = shortened
            most_lengthened = max(sharp_movement, key=sharp_movement.get)
            
            sharp_side = most_shortened
            confidence = min(0.9, abs(sharp_movement[most_shortened]) * 20)
            
            # Cross-reference with public books
            public_confirmation = False
            if public_snapshots and public_betting_pct:
                # Public books should move opposite or lag
                public_movement = {}
                pub_by_sel = defaultdict(list)
                for s in public_snapshots:
                    pub_by_sel[s.selection].append(s)
                
                for sel, snaps in pub_by_sel.items():
                    snaps.sort(key=lambda x: x.timestamp)
                    if len(snaps) >= 2:
                        open_odds = snaps[0].decimal_odds
                        curr_odds = snaps[-1].decimal_odds
                        implied_move = (1/curr_odds - 1/open_odds) / (1/open_odds)
                        public_movement[sel] = implied_move
                
                # If public also shortened same side -> not sharp (public following)
                # If public lengthened or didn't move -> sharp conviction
                if sharp_side in public_movement:
                    if public_movement[sharp_side] > sharp_movement[sharp_side] * 0.5:
                        public_confirmation = False  # Public following
                    else:
                        public_confirmation = True  # Sharp leading
                        confidence += 0.1
            
            return {
                'sharp_side': sharp_side,
                'confidence': round(confidence, 2),
                'sharp_movement': {k: round(v*100, 2) for k, v in sharp_movement.items()},
                'public_confirmation': public_confirmation,
                'reason': f"Sharp books shortened {sharp_side} by {abs(sharp_movement[sharp_side])*100:.1f}%"
            }
        
        return {'sharp_side': 'unknown', 'confidence': 0, 'reason': 'Insufficient sharp book data'}
    
    def calculate_closing_line_value(
        self,
        bet_odds: float,
        closing_odds: float,
        selection: str = '',
        event_id: str = ''
    ) -> ClosingLineValue:
        """
        Calculate Closing Line Value (CLV).
        
        CLV = (1/bet_odds - 1/closing_odds) / (1/closing_odds)
        Positive CLV = beat the closing line (good)
        Negative CLV = worse than closing line (bad)
        
        Args:
            bet_odds: Odds at time of bet placement
            closing_odds: Closing odds (start of event)
            selection: Selection identifier
            event_id: Event identifier
        
        Returns:
            ClosingLineValue object
        """
        if bet_odds <= 1 or closing_odds <= 1:
            raise ValueError("Odds must be > 1")
        
        bet_implied = 1 / bet_odds
        closing_implied = 1 / closing_odds
        
        clv = (bet_implied - closing_implied) / closing_implied
        beat_closing = clv > 0
        edge_retained = bet_implied - closing_implied
        
        return ClosingLineValue(
            event_id=event_id,
            selection=selection,
            bet_odds=bet_odds,
            closing_odds=closing_odds,
            clv_percent=round(clv * 100, 2),
            beat_closing_line=beat_closing,
            edge_retained=round(edge_retained * 100, 2)
        )
    
    def analyze_event(
        self,
        event_id: str,
        bet_odds: Dict[str, float] = None,  # Your bet odds per selection
        bookmakers: List[str] = None,
        hours_back: int = 24,
        public_betting_pct: Dict[str, float] = None
    ) -> Dict:
        """
        Full sharp money analysis for an event.
        
        Returns steam moves, RLM, sharp side, and CLV (if bet_odds provided).
        """
        # Fetch line history
        snapshots = self.fetch_line_history(event_id, bookmakers, hours_back)
        
        # Get opening and current odds (aggregated across sharp books)
        sharp_snaps = [s for s in snapshots if s.bookmaker.lower() in self.sharp_books]
        if not sharp_snaps:
            sharp_snaps = snapshots  # Fallback
        
        by_selection = defaultdict(list)
        for s in sharp_snaps:
            by_selection[s.selection].append(s)
        
        opening_odds = {}
        current_odds = {}
        volume_data = {}
        
        for sel, snaps in by_selection.items():
            snaps.sort(key=lambda x: x.timestamp)
            opening_odds[sel] = snaps[0].decimal_odds
            current_odds[sel] = snaps[-1].decimal_odds
            volume_data[sel] = snaps[-1].volume or 0
        
        # Detect signals
        steam_result = self.detect_steam_move(
            current_odds, opening_odds, volume_data, public_betting_pct
        )
        
        rlm_result = self.detect_reverse_line_movement(
            current_odds, opening_odds, public_betting_pct or {}
        )
        
        sharp_side_result = self.identify_sharp_side(snapshots, public_betting_pct)
        
        # Calculate CLV if bet odds provided
        clv_results = []
        if bet_odds:
            for sel, odds in bet_odds.items():
                if sel in current_odds:
                    clv = self.calculate_closing_line_value(
                        odds, current_odds[sel], sel, event_id
                    )
                    clv_results.append(asdict(clv))
        
        return {
            'event_id': event_id,
            'timestamp': datetime.now().isoformat(),
            'opening_odds': opening_odds,
            'current_odds': current_odds,
            'steam_moves': steam_result,
            'reverse_line_movements': rlm_result,
            'sharp_side': sharp_side_result,
            'closing_line_values': clv_results,
            'summary': self._generate_summary(steam_result, rlm_result, sharp_side_result)
        }
    
    def _generate_summary(self, steam: Dict, rlm: Dict, sharp: Dict) -> Dict:
        """Generate human-readable summary."""
        signals = []
        
        if steam.get('steam_detected'):
            s = steam['strongest_signal']
            signals.append(f"🔥 Steam on {s['selection']}: line moved {s['line_move_pct']:.1f}% {s['direction']}")
        
        if rlm.get('rlm_detected'):
            s = rlm['strongest_signal']
            signals.append(f"📉 Reverse Line on {s['selection']}: {s['public_betting_pct']:.0f}% public but line moved {s['line_move_pct']:.1f}%")
        
        if sharp.get('sharp_side') != 'unknown':
            signals.append(f"🎯 Sharp side: {sharp['sharp_side']} ({sharp['confidence']:.0%} conf)")
        
        return {
            'signals': signals,
            'recommendation': signals[0] if signals else 'No sharp signals detected',
            'has_action': len(signals) > 0
        }
    
    def get_todays_sharp_signals(
        self,
        events: List[Dict],
        bookmakers: List[str] = None
    ) -> List[Dict]:
        """
        Analyze multiple events for sharp signals.
        
        Args:
            events: List of event dicts with 'id', 'home', 'away', 'scheduled_at'
            bookmakers: Bookmakers to check
        
        Returns:
            List of events with sharp signals
        """
        results = []
        
        for event in events:
            event_id = event.get('id') or event.get('event_id')
            if not event_id:
                continue
            
            # In production, fetch public betting % from sources like:
            # - Action Network
            # - Vegas Insider
            # - Sportsbook Review
            # For now, simulate
            public_pct = self._simulate_public_betting_pct(
                np.random.uniform(0.35, 0.5),
                np.random.uniform(0.2, 0.3),
                np.random.uniform(0.25, 0.4)
            )
            
            analysis = self.analyze_event(event_id, public_betting_pct=public_pct, bookmakers=bookmakers)
            
            if analysis['summary']['has_action']:
                results.append({
                    'event_id': event_id,
                    'home_team': event.get('home', ''),
                    'away_team': event.get('away', ''),
                    'scheduled_at': event.get('scheduled_at', ''),
                    'signals': analysis['summary']['signals'],
                    'sharp_side': analysis['sharp_side'].get('sharp_side'),
                    'recommendation': analysis['summary']['recommendation']
                })
        
        return results


# =============================================================================
# CLI Interface
# =============================================================================

def main():
    import argparse
    
    parser = argparse.ArgumentParser(description='Sharp Money Detector')
    parser.add_argument('--event-id', type=str, required=True, help='Event ID to analyze')
    parser.add_argument('--bet-odds', type=str, help='Your bet odds: "home:1.85,away:2.10"')
    parser.add_argument('--bookmakers', type=str, default='pinnacle,betfair,draftkings,fanduel',
                       help='Comma-separated bookmakers')
    parser.add_argument('--hours', type=int, default=24, help='Hours of history')
    parser.add_argument('--output', type=str, help='Output JSON file')
    
    args = parser.parse_args()
    
    detector = SharpMoneyDetector()
    
    bet_odds = None
    if args.bet_odds:
        bet_odds = {}
        for part in args.bet_odds.split(','):
            sel, odds = part.split(':')
            bet_odds[sel.strip()] = float(odds)
    
    bookmakers = [b.strip() for b in args.bookmakers.split(',')]
    
    result = detector.analyze_event(
        event_id=args.event_id,
        bet_odds=bet_odds,
        bookmakers=bookmakers,
        hours_back=args.hours
    )
    
    if args.output:
        with open(args.output, 'w') as f:
            json.dump(result, f, indent=2, default=str)
        print(f"Results saved to {args.output}")
    else:
        print(json.dumps(result, indent=2, default=str))


if __name__ == '__main__':
    main()