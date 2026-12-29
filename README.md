# Badge Lab

An offline editor for the FOSSASIA LED badge from 40C3. Choose a **horizontal (44 × 11)** or **vertical (11 × 44)** layout to preview 15 animations, scroll text or draw your own loops of up to 42 frames.

![Amber LEDs spelling 40C3 dissolve into particles and reassemble](docs/dissolve.gif)

Download and unzip the project, then open `index.html` in desktop Chrome. No server or build required.

To upload over USB-C, select **Send to badge → Choose badge → CH583 → Upload**. **Uploading replaces all saved messages.** The stock firmware stays intact.

### Scrolling text

In **Text**, choose **Across**, **Vertical**, **Two lines** (both move together) or **Opposite** (the bottom line moves the other way). Press **A** to reverse and **B** to invert. The two-line modes use five-pixel letters with a one-pixel gap.

The preview and upload use the same loop of up to 42 frames. Longer messages scroll faster. A warning appears above two pixels per frame, a readability guideline.

### Social Battery

Open `index.html#battery` and choose **Open**, **Brief** or **Busy**. Each has two optional lines of up to nine characters. Leave a field empty to use its suggested text. For example, enter your name on the first line of Open to show it above **SAY HI!**. Edits last until you reload the page.

USB upload writes all three messages in order, starting with your selection. Tap the badge’s second button to advance to the next message. GIF export and Draw use only the selected message.

For development, run `make test` with Zig and Node.js installed.
