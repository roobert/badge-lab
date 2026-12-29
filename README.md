# Badge Lab

An offline editor for the FOSSASIA LED badge from 40C3. Choose a **horizontal (44 × 11)** or **vertical (11 × 44)** layout to preview 14 animations, scroll text or draw your own loops of up to 42 frames.

![Amber LEDs spelling 40C3 dissolve into particles and reassemble](docs/dissolve.gif)

Download and unzip the project, then open `index.html` in desktop Chrome. No server or build required.

To upload over USB-C, select **Send to badge → Choose badge → CH583 → Upload**. **Uploading replaces all saved messages.** The stock firmware stays intact.

For development, run `make test` with Zig and Node.js installed.
