import {defineConfig} from 'vite';
export default defineConfig({server:{host:'0.0.0.0',allowedHosts:['.e2b.app'],proxy:{'/ws':{target:'ws://127.0.0.1:4101',ws:true},'/api':{target:'http://127.0.0.1:4101'}}}});
