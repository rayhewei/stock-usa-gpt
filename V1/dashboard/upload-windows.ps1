# Send one signed request to the fixed Site using Windows networking.
$ErrorActionPreference='Stop'
try {
 $request=[Console]::ReadLine() | ConvertFrom-Json
 if(!(($request.method -ceq 'GET' -and $request.path -ceq '/sync/status') -or
      ($request.method -ceq 'PUT' -and $request.path -cmatch '^/sync/(manifest|panel/20\d\d-\d\d-\d\d/[a-f0-9]{24})$'))){throw 'Invalid request'}
 $params=@{
  Uri='https://stockusa-signals-v1.open-mole-5662.chatgpt.site'+$request.path
  Method=$request.method
  Headers=@{'x-stock-time'=$request.time;'x-stock-signature'=$request.signature;'Cache-Control'='no-store'}
  ContentType='application/json'
  UserAgent='StockUSA-Dashboard-Publisher/1.0'
  MaximumRedirection=0
  TimeoutSec=12
  SkipHttpErrorCheck=$true
 }
 if($request.method -ceq 'PUT'){$params.Body=[Convert]::FromBase64String($request.body)}
 $response=Invoke-WebRequest @params
 if($response.RawContentLength -gt 524288){throw 'Reply too large'}
 $data=if($response.StatusCode -eq 200){[Convert]::ToBase64String($response.RawContentStream.ToArray())}else{''}
 [Console]::WriteLine((@{status=[int]$response.StatusCode;data=$data}|ConvertTo-Json -Compress))
}catch{exit 1}
