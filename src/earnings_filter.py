"""Calendar-aware, point-in-time earnings restrictions."""
import pandas as pd


def aware(value):
    stamp=pd.Timestamp(value)
    if stamp.tzinfo is None or pd.isna(stamp): raise ValueError('Timezone-aware timestamp required')
    return stamp.tz_convert('UTC')


class EarningsFilter:
    def __init__(self,events,calendar,rules,sessions,strict=True):
        self.events=[]
        self.warnings=[]
        self.calendar=calendar
        if events.attrs.get('coverage_verified') is not True:
            if strict: raise ValueError('Earnings point-in-time coverage is not verified')
            self.warnings.append('Unverified earnings coverage: provisional run')
        columns={'event_id','announcement_timestamp','known_at','source'}
        if not columns.issubset(events.columns): raise ValueError('Missing earnings columns')
        if events.event_id.duplicated().any(): raise ValueError('Duplicate earnings event/version IDs')
        def window(event):
            day=pd.Timestamp(event.tz_convert(rules['data']['timezone']).date())
            applicable=calendar.date_to_session(day,direction='next')
            if calendar.is_session(day) and event>=calendar.session_close(applicable):
                applicable=calendar.next_session(applicable)
            exit_session=calendar.previous_session(applicable)
            deadline=calendar.session_close(calendar.previous_session(exit_session))
            first=applicable
            while calendar.session_open(first)<event: first=calendar.next_session(first)
            resume=first
            for _ in range(rules['earnings']['sessions_after']): resume=calendar.next_session(resume)
            start=applicable
            for _ in range(rules['earnings']['sessions_before']): start=calendar.previous_session(start)
            return dict(start=start,resume=resume,exit=exit_session,deadline=deadline)

        for row in events.to_dict('records'):
            interval=None
            if pd.isna(row['announcement_timestamp']):
                if row.get('announcement_precision') not in ('after_close_interval','premarket_interval'):
                    raise ValueError('Missing earnings timestamp or explicit announcement interval')
                lower,upper=aware(row['announcement_earliest']),aware(row['announcement_latest'])
                if lower>=upper: raise ValueError('Invalid earnings announcement interval')
                # The interval is [lower, upper). Never invent an exact release
                # time from a conference-call time or backdate the actual release.
                bounds=window(lower),window(upper-pd.Timedelta(nanoseconds=1))
                if bounds[0]!=bounds[1]:
                    raise ValueError('Earnings interval has ambiguous trading-session restrictions')
                restriction=bounds[0];event=None;interval=[lower,upper]
            else:
                event=aware(row['announcement_timestamp']);restriction=window(event)
            try: known=aware(row['known_at'])
            except (ValueError,TypeError):
                if strict: raise ValueError('Missing earnings historical known-at timestamp')
                self.warnings.append('Unknown historical schedule: ignored event; provisional')
                continue
            if not row['source']: raise ValueError('Earnings source required')
            relevant=restriction['resume']>=sessions[0] and restriction['start']<=sessions[-1]
            self.events.append({'known':known,**restriction,'event':event,'announcement_interval':interval,
                                'logical_id':row.get('logical_event_id',row['event_id']),
                                'relevant':relevant})
        # Actual release times become public at release time. A prior dated notice
        # can already establish the required exit/blackout, without backdating the
        # actual release timestamp's availability to that earlier notice.
        for e in self.events:
            if not e['relevant'] or e['known']<=e['deadline']: continue
            protective_notice=any(p['logical_id']==e['logical_id'] and p['known']<=e['deadline']
                                  and p['exit']<=e['exit'] and p['start']<=e['start']
                                  and self.calendar.session_open(p['resume'])>e['known']
                                  for p in self.events)
            if not protective_notice:
                if strict: raise ValueError('Earnings schedule was not known before required exit decision')
                self.warnings.append('Late historical schedule: cannot guarantee pre-event exit')

    def restrictions(self,session,decision_timestamp):
        versions={}
        for e in self.events:
            if e['known']<=decision_timestamp:
                previous=versions.get(e['logical_id'])
                if previous is None or previous['known']<e['known']: versions[e['logical_id']]=e
                elif previous['known']==e['known'] and any(previous[k]!=e[k] for k in ('start','resume','exit')):
                    raise ValueError('Conflicting earnings versions with identical known-at timestamps')
        known=list(versions.values())
        blackout=any(e['start']<=session<e['resume'] for e in known)
        must_exit=any(e['exit']<=session<e['resume'] for e in known)
        return blackout,must_exit
