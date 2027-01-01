# AFFIDARE Web Serial Debug

English | [简体中文](ReadMe.zh-CN.md)

A serial port terminal that runs in your browser, with a one-click self-test and a manual for the AFFIDARE USB-C to TTL serial adapter.

- Serial terminal: [https://affidare.github.io/web-serial-debug/](https://affidare.github.io/web-serial-debug/)
- Adapter self-test: [https://affidare.github.io/web-serial-debug/#test](https://affidare.github.io/web-serial-debug/#test)
- Adapter manual: [https://affidare.github.io/web-serial-debug/manual.html](https://affidare.github.io/web-serial-debug/manual.html)

Use Chrome or Edge on a computer. Other browsers have not been tested.

![Screenshot of the serial terminal](imgs/main-en.png)

## Features

- Interface in English and Chinese. English is the default, and your choice is saved
- Adapter self-test: with the jumper across TXD and RXD, checks the adapter at 115200, 9600 and 921600 baud
- No driver to install for the AFFIDARE adapter on Windows 10, Windows 11 or macOS
- Reconnects automatically when the device is unplugged and plugged back in
- All serial settings can be changed and are saved automatically
- Log as HEX, text or ANSI color, with auto scroll, copy and export
- Merges incoming data into packets with an adjustable timeout
- Quick send lists with groups, import and export
- Settings import and export
- Custom scripts that process received data and send replies
- Ctrl+Enter to send
- All libraries are included in `lib`, with no external CDN and no visitor tracking

## How to use

1. Click **Open port** and choose your serial device. Set the baud rate and other settings to match it first.
2. Received data appears in the log in the middle. Choose HEX, text or ANSI color as the log type.
3. Type in the box at the bottom and click **Send**. You can send text or HEX, append CRLF, or send in a loop.
4. Save commands you use often in **Quick send** on the right.

## Run it locally

The site is made of static files and needs no build step. Browsers allow serial access only over HTTPS or on localhost:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Custom scripts

Scripts are written in JavaScript and run in a Web Worker. They receive data through `message` events and send it with `postMessage`. Run only scripts you trust.

```javascript
addEventListener('message', function ({data}) {
    if(data.type=='uart_receive')
    {
        postMessage({type:'log',data:'Message length: '+data.data.length});
        //Echo the data back
        postMessage({type:'uart_send',data:data.data});
    }
})
setInterval(function(){
    //Send periodically
    postMessage({type:'uart_send_txt',data:'hello world'});
},1000);
```

Messages your script receives:

```js
{
    "type":"uart_receive", //String, the only type at present
    "data":[0,1] //Array of byte values
}
```

Messages your script can send:

```js
{
    "type":"uart_send",
    "data":[0,1]
}
```

| Type          | Data                         | What it does           |
| ------------- | ---------------------------- | ---------------------- |
| uart_send     | Uint8Array or array of bytes | Sends bytes            |
| uart_send_txt | String                       | Sends text             |
| uart_send_hex | String                       | Sends a HEX string     |
| log           | String                       | Writes to the log      |

## License and credits

Licensed under the [Apache License 2.0](LICENSE).

Based on [itldg/web-serial-debug](https://github.com/itldg/web-serial-debug) and modified by AFFIDARE. Main changes: English and Chinese interface, adapter self-test, manual, bundled libraries, visitor tracking removed, and usability fixes.

Bundled libraries keep their own licenses: Bootstrap, Bootstrap Icons, CodeMirror and ansi_up.
