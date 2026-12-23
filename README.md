# Cluster playground

Three hosts, a handful of virtual machines, and a button that kills hardware. Break it here so you know what happens when it breaks for real.

![One host is down and its machines restarted on the other two](docs/screenshot.png)

**[Play it here](https://benjamingalaz.github.io/cluster-playground/)**, or open `index.html` in a browser. There is nothing to install or build.

## Things to try

1. **Kill a host with room to spare.** Its machines restart on the others. It is a restart, not magic: they were down for a moment.
2. **Do the same when it is packed full.** Nothing fits, and the database stays down.
3. **Empty a host instead of killing it.** The machines move while running. That is the difference between planned work and a bad night.
4. **Raise the reserve and start one more machine.** Admission control says no. Annoying today, useful the day a host dies.
5. **Balance an uneven cluster** and see which moves were worth it.

## What it leaves out

It teaches the ideas behind vSphere HA, DRS and maintenance mode. It does not copy them.

- Only memory counts. Real clusters also weigh CPU, networks, storage and rules between machines.
- Every machine uses all of its memory here. Real percentage-based admission control works with reservations, not with what the machine is configured for.
- Balancing here only evens out memory. DRS looks at much more.

Do not size a real cluster with it.

## How it is made

`model.js` holds the rules and knows nothing about the page, so it can be tested alone. `app.js` draws it.

```bash
node --test
```

MIT license. Fonts are under the SIL Open Font License, with their texts in `fonts/`. Not affiliated with VMware or Broadcom.
