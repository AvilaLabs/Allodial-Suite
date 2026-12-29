// Reads codes from the pictures of the camera, beside the page. It can't connect to anything and keeps nothing.
'use strict';
importScripts('scan.js');

onmessage = ({ data: { w, h, data } }) => postMessage(Scan.read(Scan.gray(new Uint8Array(data)), w, h));
