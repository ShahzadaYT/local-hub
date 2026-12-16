import { expect, it } from 'vitest'
import { commandWarnings } from './agent'

it('flags the commands worth a second look and stays quiet on ordinary ones', () => {
  expect(commandWarnings('python test.py')).toEqual([])
  expect(commandWarnings('dir')).toEqual([])
  expect(commandWarnings('del notes.txt')).toContain('This deletes files.')
  expect(commandWarnings('curl https://example.com')).toContain('This talks to the internet.')
  expect(commandWarnings('type C:\\Users\\me\\secret.txt')).toContain('This mentions places outside the working folder.')
  expect(commandWarnings('npm install left-pad')).toContain('This installs software.')
  expect(commandWarnings('powershell -enc aGk=')).toContain('This hides what it does. Refuse it unless you know why.')
})
