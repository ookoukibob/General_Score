# MusicXML regression fixtures

## Echigo-Jishi.musicxml

- Work: 越後獅子 (*Echigo-Jishi*).
- Format: MusicXML 4.0, exported by Finale v27 for Mac on 2021-06-04.
- Musical source credit: arrangers Y. Nagai and K. Kobatake.
- Rights statement embedded in the source file: "Transcription donated to the public domain, 2005 by Tom Potter."
- Canonical source page: https://www.musicxml.com/music-in-musicxml/example-set/ (the "Echigo-Jishi" entry in the contributed examples section).
- Retrieved copy: https://github.com/rekafekili/fl_music_xml_parser/blob/main/assets/Echigo-Jishi/Echigo-Jishi.musicxml

The fixture is kept intact as an external regression input. Its layout metadata, lyrics, and directions exceed the current canonical model; the tests assert that import reports those losses while preserving the sequential pitches, rests, measure durations, and time signatures that v1 can represent.
