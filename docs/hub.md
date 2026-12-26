# Running a hub

```sh
npm run hub
```

| Setting | What it is |
| --- | --- |
| `GIT4KIDS_HUB_DATA` | Where everything is kept. Default `./data` |
| `GIT4KIDS_HUB_SECOND` | A second place, on another disk. Projects are copied as they change, the class lists once an hour |
| `GIT4KIDS_HUB_PORT`, `GIT4KIDS_HUB_HOST` | Default `4225` and `127.0.0.1` |
| `GIT4KIDS_HUB_PROXY` | Set to `1` when it sits behind something that speaks https. Cookies are then only sent over https, and the caller's address is read from the last entry in `X-Forwarded-For` |
| `GIT4KIDS_HUB_INVITE` | A word teachers need to start a class. Without it, anybody can |

A hub on the internet has to be behind https. The program on the kids' computers refuses to send a secret word to anything else.

## Who sees what

| | The people working on it | Their teacher | The class | Everybody else |
| --- | --- | --- | --- | --- |
| A project | sees and changes | sees | nothing | nothing |
| A project shown to the class | sees and changes | sees | sees, plays, gives feedback, makes own versions | nothing |

There is no search, no public page, no messages between kids outside a project, and no contact between classes.

- **Kids** come in with a class code, a first name and a secret word they choose. No email, last name or birthday. The secret word is stored scrambled (scrypt) and cannot be looked up; the teacher can give a new one.
- **Feedback** that looks like it holds a phone number, address, email or link is refused. This catches the plain cases only.
- **"Tell the teacher"** is on every project that is shown.
- **Erasing.** The teacher can erase a project for good, by typing its name. It is the one place where git4kids really removes something, and it is removed from the second place too. Copies that were already on a kid's own computer stay there.
- Each record that comes in is logged with the account it came from, since the name inside a record is only what somebody's computer said.

## Before it is opened to real schools

This is a working hub, not a finished business. Still to be done:

- A legal look at data protection for children: a data processing agreement with schools, how long things are kept, access and erasure on request.
- Email for teachers: confirming the address, and a way back in when the password is forgotten.
- Payment.
- Sign-in through the schools' own system (UNI-Login in Denmark).
- More than one machine. It is built for one, with everything on its disk.
