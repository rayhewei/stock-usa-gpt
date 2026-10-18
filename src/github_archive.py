"""Append-only GitHub archive; SHA conflict protection for mutable monitoring state."""
import base64
import os
from pathlib import Path
from urllib.parse import quote
import requests


class GitHubArchive:
    def __init__(self, repository, branch, token, *, session=None):
        if not repository or len(repository.split('/')) != 2 or not token:
            raise ValueError('Explicit repository and GitHub token required')
        self.base='https://api.github.com/repos/'+repository
        self.branch=branch
        self.session=session or requests.Session()
        self.session.headers.update(Authorization='Bearer '+token,
            Accept='application/vnd.github+json', **{'X-GitHub-Api-Version':'2022-11-28'})

    def request(self, method, path, **kwargs):
        response=self.session.request(method,self.base+path,timeout=30,**kwargs)
        if response.status_code==404: return None
        response.raise_for_status()
        return response.json()

    def ensure_branch(self, source_sha=None):
        if self.request('GET','/git/ref/heads/'+quote(self.branch,safe='')) is None:
            if source_sha is None:
                repository=self.request('GET','')
                if not repository: raise PermissionError('Archive repository is unavailable')
                base=self.request('GET','/git/ref/heads/'+quote(repository['default_branch'],safe=''))
                if not base: raise ValueError('Initialize the private archive repository before collection')
                source_sha=base['object']['sha']
            result=self.request('POST','/git/refs',json={'ref':'refs/heads/'+self.branch,'sha':source_sha})
            if result is None: raise RuntimeError('Archive branch creation failed')

    def read(self,path):
        item=self.request('GET','/contents/'+quote(path,safe='/'),params={'ref':self.branch})
        if item is None: return None,None
        if item.get('encoding')=='base64': return base64.b64decode(item['content']),item['sha']
        blob=self.request('GET','/git/blobs/'+item['sha'])
        if not blob or blob.get('encoding')!='base64': raise ValueError('Unsupported archive object')
        return base64.b64decode(blob['content']),item['sha']

    def write(self,path,content,*,expected_sha=None):
        payload={'message':'StockGPT evidence: '+path,'branch':self.branch,
                 'content':base64.b64encode(content).decode()}
        if expected_sha: payload['sha']=expected_sha
        result=self.request('PUT','/contents/'+quote(path,safe='/'),json=payload)
        if not result: raise RuntimeError('Archive persistence failed')
        return result['content']['sha']

    def append(self,path,content):
        previous,_=self.read(path)
        if previous is not None:
            if previous != content: raise FileExistsError('Immutable archive conflict: '+path)
            return
        self.write(path,content)


def from_environment(branch):
    return GitHubArchive(os.environ.get('GITHUB_REPOSITORY'),branch,os.environ.get('GITHUB_TOKEN'))
