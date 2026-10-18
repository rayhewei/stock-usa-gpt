"""App-token Slack delivery. Never borrow ChatGPT connector credentials."""
import requests


def message(event):
    category=event['category']
    if category=='MATERIAL_FAILURE':
        return f"StockGPT system failure | {event['symbol']} | {event['code']} | {event['detail']} | data: {event.get('data_status','INVALID')}"
    return (f"StockGPT {category} | {event['symbol']} | signal: {event['signal']} | "
        f"signal date: {event['signal_date']} | earliest execution: {event['earliest_execution_session']} | "
        f"strategy: {event['strategy_version']} | data: {event['data_status']} | research notification; no orders placed")


def send(event,identifier,token,channel,*,timeout=20,post=requests.post):
    if not token or not channel: return 'RETRYABLE',{'error':'Slack app token/channel not configured; no request sent'}
    try:
        response=post('https://slack.com/api/chat.postMessage',headers={'Authorization':'Bearer '+token},
            json={'channel':channel,'text':message(event),'unfurl_links':False,'unfurl_media':False},timeout=timeout)
        if response.status_code==429: return 'RETRYABLE',{'error':'rate_limited','retry_after':response.headers.get('Retry-After')}
        if response.status_code>=500: return 'UNCERTAIN',{'error':'Slack server error; delivery status unknown'}
        if response.status_code>=400: return 'RETRYABLE',{'error':'Slack HTTP request rejected','status_code':response.status_code}
        body=response.json()
        if not body.get('ok'): return 'RETRYABLE',{'error':str(body.get('error','Slack rejected request'))}
        if body.get('channel')!=channel: return 'UNCERTAIN',{'error':'Slack returned unexpected conversation'}
        return 'SENT',{'channel':body['channel'],'ts':body['ts']}
    except (requests.RequestException,ValueError,KeyError):
        # Timeout/crash may have occurred after Slack accepted the message.
        return 'UNCERTAIN',{'error':'Slack delivery outcome unknown; reconcile before retrying'}
