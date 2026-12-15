import agent
from unittest.mock import patch
with patch('subprocess.check_output',return_value=b'[]') as listing, patch('subprocess.run') as run:
    assert agent.launch({'label':'-bad'},1)=='failed'
    listing.assert_not_called()
    assert agent.launch({'label':'one'},1)=='created'
    assert 'local:alpm-one' in run.call_args.args[0]
    listing.return_value=b'[{}]'
    assert agent.launch({'label':'two'},1)=='capacity'
    run.assert_called_once()
print('Agent checks passed')
