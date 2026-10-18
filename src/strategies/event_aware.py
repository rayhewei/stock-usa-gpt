"""Momentum gated by the engine's exact point-in-time earnings restrictions."""
import hashlib
import exchange_calendars as xcals
from .common import signal_frame
from .extension_common import ExtensionStrategy, momentum
from src.earnings_filter import EarningsFilter


class Strategy(ExtensionStrategy):
    family = 'event_aware'

    def __init__(self, parameters=None, *, events=None, **kwargs):
        super().__init__(parameters, **kwargs)
        self.events = None if events is None else events.copy(deep=True)

    def _fit(self, targets, label_end):
        if self.events is None:
            raise ValueError('Verified point-in-time earnings calendar required')
        cal = xcals.get_calendar(self.rules['data']['exchange_calendar'])
        sessions = cal.sessions_in_range(self.history.index[0], cal.next_session(self.development_end))
        # Fail closed for missing coverage or unknowable historical schedules.
        self.event_filter = EarningsFilter(self.events, cal, self.rules, sessions, strict=True)

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        score = momentum(combined, self.parameters['lookback']).reindex(features.index)
        for date, timestamp in features.signal_timestamp_utc.items():
            execution = self.event_filter.calendar.next_session(date)
            blackout, must_exit = self.event_filter.restrictions(execution, timestamp)
            if blackout or must_exit:
                score.loc[date] = 0.
        return signal_frame(features, score, self.parameters['minimum_momentum'])

    def metadata(self):
        result = super().metadata()
        result['event_data_sha256'] = hashlib.sha256(self.events.to_csv().encode()).hexdigest()
        result['event_coverage_verified'] = self.events.attrs.get('coverage_verified') is True
        return result
