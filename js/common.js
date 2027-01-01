//Modified by AFFIDARE, based on web-serial-debug by itldg (Apache License 2.0)
;(function () {
	const { t, setText } = i18n
	const serialSupported = 'serial' in navigator
	//不支持串口时使用空实现,保证页面其他功能可用
	const serial = navigator.serial ?? Object.assign(new EventTarget(), { getPorts: async () => [] })
	if (!serialSupported) {
		setStatus('danger', 'unsupported')
		document.getElementById('serial-select-port').disabled = true
		document.getElementById('serial-open-or-close').disabled = true
	}
	let serialPort = null
	serial.getPorts().then((ports) => {
		if (ports.length > 0) {
			serialPort = ports[0]
			serialStatuChange(true)
		}
	})
	let reader
	//适配器自检正在占用串口
	let selfTesting = false
	//读取任务,串口关闭后结束
	let readTask = null
	//串口目前是打开状态
	let serialOpen = false
	//串口目前是手动关闭状态
	let serialClose = true
	//串口分包合并时钟
	let serialTimer = null
	//串口循环发送时钟
	let serialloopSendTimer = null
	//串口缓存数据
	let serialData = []
	//文本解码
	let textdecoder = new TextDecoder()
	let currQuickSend = []
	//快捷发送列表
	const getDefaultQuickSendList = () => [
		{
			name: t('atGroup'),
			list: [
				{
					name: t('atTest'),
					content: 'AT',
					hex: false,
				},
				{
					name: t('atRestart'),
					content: 'AT+RST',
					hex: false,
				},
				{
					name: t('atVersion'),
					content: 'AT+GMR',
					hex: false,
				},
				{
					name: t('atCommands'),
					content: 'AT+CMD?',
					hex: false,
				},
				{
					name: t('atDeepSleep'),
					content: 'AT+GSLP=60000',
					hex: false,
				},
				{
					name: t('atEchoOn'),
					content: 'ATE1',
					hex: false,
				},
				{
					name: t('atEchoOff'),
					content: 'ATE0',
					hex: false,
				},
				{
					name: t('atRestore'),
					content: 'AT+RESTORE',
					hex: false,
				},
				{
					name: t('atUartCur'),
					content: 'AT+UART_CUR?',
					hex: false,
				},
				{
					name: t('atUartDef'),
					content: 'AT+UART_DEF=115200,8,1,0,3',
					hex: false,
				},
				{
					name: t('atSleep'),
					content: 'AT+SLEEP?',
					hex: false,
				},
				{
					name: t('atRam'),
					content: 'AT+SYSRAM?',
					hex: false,
				},
				{
					name: t('atSysmsg'),
					content: 'AT+SYSMSG?',
					hex: false,
				},
				{
					name: t('atFlash'),
					content: 'AT+SYSFLASH?',
					hex: false,
				},
				{
					name: t('atTimestamp'),
					content: 'AT+SYSTIMESTAMP?',
					hex: false,
				},
				{
					name: t('atSyslog'),
					content: 'AT+SYSLOG?',
					hex: false,
				},
				{
					name: t('atSyspara'),
					content: 'AT+SYSPARA?',
					hex: false,
				},
			],
		},
	]
	let quickSendList = getDefaultQuickSendList()
	let worker = null
	//工具配置
	let toolOptions = {
		//自动滚动
		autoScroll: true,
		//显示时间 界面未开放
		showTime: true,
		//日志类型
		logType: 'hex&text',
		//分包合并时间
		timeOut: 50,
		//末尾加回车换行
		addCRLF: false,
		//HEX发送
		hexSend: false,
		//循环发送
		loopSend: false,
		//循环发送时间
		loopSendTime: 1000,
		//输入的发送内容
		sendContent: '',
		//快捷发送选中索引
		quickSendIndex: 0,
	}

	//生成快捷发送列表
	let quickSend = document.getElementById('serial-quick-send')
	let sendList = localStorage.getItem('quickSendList')
	if (sendList) {
		quickSendList = JSON.parse(sendList)
	}
	function renderQuickGroups() {
		quickSend.innerHTML = ''
		quickSendList.forEach((item, index) => {
			let option = document.createElement('option')
			option.innerText = item.name
			option.value = index
			quickSend.appendChild(option)
		})
	}
	renderQuickGroups()

	//快捷发送列表被单击
	document.getElementById('serial-quick-send-content').addEventListener('click', (e) => {
		let curr = e.target
		if (curr.tagName != 'BUTTON') {
			curr = curr.parentNode
		}
		if (curr.tagName != 'BUTTON') {
			return
		}
		const index = Array.from(curr.parentNode.parentNode.children).indexOf(curr.parentNode)
		if (curr.classList.contains('quick-remove')) {
			currQuickSend.list.splice(index, 1)
			curr.parentNode.remove()
			saveQuickList()
			return
		}
		if (curr.classList.contains('quick-send')) {
			let item = currQuickSend.list[index]
			if (item.hex) {
				sendHex(item.content)
				return
			}
			sendText(item.content)
		}
	})
	//快捷列表双击改名
	document.getElementById('serial-quick-send-content').addEventListener('dblclick', (e) => {
		let curr = e.target
		if (curr.tagName != 'INPUT' || curr.type != 'text') {
			return
		}
		const index = Array.from(curr.parentNode.parentNode.children).indexOf(curr.parentNode)
		changeName((name) => {
			currQuickSend.list[index].name = name
			curr.parentNode.outerHTML = getQuickItemHtml(currQuickSend.list[index])
			saveQuickList()
		}, currQuickSend.list[index].name)
	})
	//快捷发送列表被改变
	document.getElementById('serial-quick-send-content').addEventListener('change', (e) => {
		let curr = e.target
		if (curr.tagName != 'INPUT') {
			return
		}
		const index = Array.from(curr.parentNode.parentNode.children).indexOf(curr.parentNode)
		if (curr.type == 'text') {
			currQuickSend.list[index].content = curr.value
		}
		if (curr.type == 'checkbox') {
			currQuickSend.list[index].hex = curr.checked
		}
		saveQuickList()
	})
	function saveQuickList() {
		localStorage.setItem('quickSendList', JSON.stringify(quickSendList))
	}

	const quickSendContent = document.getElementById('serial-quick-send-content')
	//快捷发送列表更换选项
	quickSend.addEventListener('change', (e) => {
		let index = e.target.value
		if (index != -1) {
			changeOption('quickSendIndex', index)
			currQuickSend = quickSendList[index]
			//
			quickSendContent.innerHTML = ''
			currQuickSend.list.forEach((item) => {
				quickSendContent.innerHTML += getQuickItemHtml(item)
			})
		}
	})
	//添加快捷发送
	document.getElementById('serial-quick-send-add').addEventListener('click', (e) => {
		const item = {
			name: t('send'),
			content: '',
			hex: false,
		}
		currQuickSend.list.push(item)
		quickSendContent.insertAdjacentHTML('beforeend', getQuickItemHtml(item))
		quickSendContent.lastElementChild.querySelector('input').focus()
		saveQuickList()
	})
	//转义引号等字符,防止内容被截断
	function escapeAttr(text) {
		return HTMLEncode(text).replaceAll('"', '&quot;')
	}
	function getQuickItemHtml(item) {
		return `<div class="d-flex p-1 border-bottom quick-item">
			<button type="button" title="${t('removeItem')}" data-i18n-title="removeItem" class="btn btn-sm btn-outline-secondary me-1 quick-remove"><i class="bi bi-x"></i></button>
			<input class="form-control form-control-sm me-1" placeholder="${t('quickContentPlaceholder')}" data-i18n-placeholder="quickContentPlaceholder" value="${escapeAttr(item.content)}">
			<button class="flex-shrink-0 me-1 align-self-center btn btn-secondary btn-sm  quick-send" title="${escapeAttr(item.name)}">${escapeAttr(item.name)}</button>
			<input class="form-check-input flex-shrink-0 align-self-center" type="checkbox" ${item.hex ? 'checked' : ''}>
		</div>`
	}
	//快捷发送分组新增
	document.getElementById('serial-quick-send-add-group').addEventListener('click', (e) => {
		changeName((name) => {
			quickSendList.push({
				name: name,
				list: [],
			})
			quickSend.innerHTML += `<option value="${quickSendList.length - 1}">${name}</option>`
			quickSend.value = quickSendList.length - 1
			quickSend.dispatchEvent(new Event('change'))
			saveQuickList()
		})
	})
	//快捷发送分组重命名
	document.getElementById('serial-quick-send-rename-group').addEventListener('click', (e) => {
		changeName((name) => {
			currQuickSend.name = name
			quickSend.options[quickSend.value].innerText = name
			saveQuickList()
		}, currQuickSend.name)
	})
	//快捷发送分组删除
	document.getElementById('serial-quick-send-remove-group').addEventListener('click', (e) => {
		if (quickSendList.length == 1) {
			return
		}
		//弹窗询问是否删除
		if (!confirm(t('confirmRemoveGroup'))) {
			return
		}
		quickSendList.splice(quickSend.value, 1)
		quickSend.options[quickSend.value].remove()
		quickSend.value = 0
		quickSend.dispatchEvent(new Event('change'))
		saveQuickList()
	})

	//导出
	document.getElementById('serial-quick-send-export').addEventListener('click', (e) => {
		let data = JSON.stringify(currQuickSend.list)
		let blob = new Blob([data], { type: 'text/plain' })
		saveAs(blob, currQuickSend.name + '.json')
	})
	//导入
	document.getElementById('serial-quick-send-import-btn').addEventListener('click', (e) => {
		document.getElementById('serial-quick-send-import').click()
	})
	document.getElementById('serial-quick-send-import').addEventListener('change', (e) => {
		let file = e.target.files[0]
		e.target.value = ''
		let reader = new FileReader()
		reader.onload = function (e) {
			let data = e.target.result
			try {
				let list = JSON.parse(data)
				currQuickSend.list.push(...list)
				list.forEach((item) => {
					quickSendContent.innerHTML += getQuickItemHtml(item)
				})
				saveQuickList()
			} catch (e) {
				showMsg(t('importFailed') + e.message)
			}
		}
		reader.readAsText(file)
	})
	//重置参数
	document.getElementById('serial-reset').addEventListener('click', (e) => {
		if (!confirm(t('confirmReset'))) {
			return
		}
		localStorage.removeItem('serialOptions')
		localStorage.removeItem('toolOptions')
		localStorage.removeItem('quickSendList')
		localStorage.removeItem('code')
		location.reload()
	})
	//导出参数
	document.getElementById('serial-export').addEventListener('click', (e) => {
		let data = {
			serialOptions: localStorage.getItem('serialOptions'),
			toolOptions: localStorage.getItem('toolOptions'),
			quickSendList: localStorage.getItem('quickSendList'),
			code: localStorage.getItem('code'),
		}
		let blob = new Blob([JSON.stringify(data)], { type: 'text/plain' })
		saveAs(blob, 'web-serial-debug.json')
	})
	//导入参数
	document.getElementById('serial-import').addEventListener('click', (e) => {
		document.getElementById('serial-import-file').click()
	})
	function setParam(key, value) {
		if (value == null) {
			localStorage.removeItem(key)
		} else {
			localStorage.setItem(key, value)
		}
	}
	document.getElementById('serial-import-file').addEventListener('change', (e) => {
		let file = e.target.files[0]
		e.target.value = ''
		let reader = new FileReader()
		reader.onload = function (e) {
			let data = e.target.result
			try {
				let obj = JSON.parse(data)
				setParam('serialOptions', obj.serialOptions)
				setParam('toolOptions', obj.toolOptions)
				setParam('quickSendList', obj.quickSendList)
				setParam('code', obj.code)
				location.reload()
			} catch (e) {
				showMsg(t('importFailed') + e.message)
			}
		}
		reader.readAsText(file)
	})
	const serialCodeContent = document.getElementById('serial-code-content')
	const serialCodeSelect = document.getElementById('serial-code-select')
	const code = localStorage.getItem('code')
	//默认脚本,注释跟随语言
	function getDefaultCode(language) {
		return `addEventListener('message', function ({data}) {
    if(data.type=='uart_receive')
    {
        postMessage({type:'log',data:'${t('codeLength', language)}'+data.data.length});
        //${t('codeReply', language)}
        postMessage({type:'uart_send',data:data.data});
    }
})
setInterval(function(){
    //${t('codeTimer', language)}
    postMessage({type:'uart_send_txt',data:'hello world'});
},1000);`
	}
	serialCodeContent.value = code || getDefaultCode()
	//代码编辑器
	var editor = CodeMirror.fromTextArea(serialCodeContent, {
		lineNumbers: true, // 显示行数
		indentUnit: 4, // 缩进单位为4
		styleActiveLine: true, // 当前行背景高亮
		matchBrackets: true, // 括号匹配
		mode: 'javascript', // 设置编辑器语言为JavaScript
		// lineWrapping: true,    // 自动换行
		theme: 'idea', // 主题
	})
	//读取本地文件
	serialCodeSelect.onchange = function (e) {
		var fr = new FileReader()
		fr.onload = function () {
			editor.setValue(fr.result)
		}
		fr.readAsText(this.files[0])
	}
	document.getElementById('serial-code-load').onclick = function () {
		serialCodeSelect.click()
	}
	//运行或停止脚本
	const code_editor_run = document.getElementById('serial-code-run')
	code_editor_run.addEventListener('click', (e) => {
		if (worker) {
			worker.terminate()
			worker = null
			code_editor_run.innerHTML = '<i class="bi bi-play"></i> <span data-i18n="run">' + t('run') + '</span>'
			editor.setOption('readOnly', false)
			editor.getWrapperElement().classList.remove('CodeMirror-readonly')
			return
		}
		editor.setOption('readOnly', 'nocursor')
		editor.getWrapperElement().classList.add('CodeMirror-readonly')
		localStorage.setItem('code', editor.getValue())
		code_editor_run.innerHTML = '<i class="bi bi-stop"></i> <span data-i18n="stop">' + t('stop') + '</span>'
		var blob = new Blob([editor.getValue()], { type: 'text/javascript' })
		worker = new Worker(window.URL.createObjectURL(blob))
		worker.onmessage = function (e) {
			if (e.data.type == 'uart_send') {
				writeData(new Uint8Array(e.data.data))
			} else if (e.data.type == 'uart_send_hex') {
				sendHex(e.data.data)
			} else if (e.data.type == 'uart_send_txt') {
				sendText(e.data.data)
			} else if (e.data.type == 'log') {
				addLogErr(e.data.data)
			}
		}
	})
	//读取参数
	let options = localStorage.getItem('serialOptions')
	if (options) {
		let serialOptions = JSON.parse(options)
		set('serial-baud', serialOptions.baudRate)
		set('serial-data-bits', serialOptions.dataBits)
		set('serial-stop-bits', serialOptions.stopBits)
		set('serial-parity', serialOptions.parity)
		set('serial-buffer-size', serialOptions.bufferSize)
		set('serial-flow-control', serialOptions.flowControl)
	}
	options = localStorage.getItem('toolOptions')
	if (options) {
		toolOptions = JSON.parse(options)
	}
	document.getElementById('serial-timer-out').value = toolOptions.timeOut
	document.getElementById('serial-log-type').value = toolOptions.logType
	setText(document.getElementById('serial-auto-scroll'), toolOptions.autoScroll ? 'autoScroll' : 'scrollPaused')
	document.getElementById('serial-add-crlf').checked = toolOptions.addCRLF
	document.getElementById('serial-hex-send').checked = toolOptions.hexSend
	document.getElementById('serial-loop-send').checked = toolOptions.loopSend
	document.getElementById('serial-loop-send-time').value = toolOptions.loopSendTime
	document.getElementById('serial-send-content').value = toolOptions.sendContent
	quickSend.value = toolOptions.quickSendIndex
	quickSend.dispatchEvent(new Event('change'))
	resetLoopSend()

	//实时修改选项
	document.getElementById('serial-timer-out').addEventListener('change', (e) => {
		changeOption('timeOut', parseInt(e.target.value))
	})
	document.getElementById('serial-log-type').addEventListener('change', (e) => {
		changeOption('logType', e.target.value)
		updateLogStyle()
	})
	function updateLogStyle() {
		serialLogs.classList.toggle('ansi', toolOptions.logType.includes('ansi'))
	}
	document.getElementById('serial-auto-scroll').addEventListener('click', function (e) {
		let autoScroll = !toolOptions.autoScroll
		setText(this, autoScroll ? 'autoScroll' : 'scrollPaused')
		changeOption('autoScroll', autoScroll)
	})
	document.getElementById('serial-send-content').addEventListener('change', function (e) {
		changeOption('sendContent', this.value)
	})
	document.getElementById('serial-add-crlf').addEventListener('change', function (e) {
		changeOption('addCRLF', this.checked)
	})
	document.getElementById('serial-hex-send').addEventListener('change', function (e) {
		changeOption('hexSend', this.checked)
	})
	document.getElementById('serial-loop-send').addEventListener('change', function (e) {
		changeOption('loopSend', this.checked)
		resetLoopSend()
	})
	document.getElementById('serial-loop-send-time').addEventListener('change', function (e) {
		changeOption('loopSendTime', parseInt(this.value))
		resetLoopSend()
	})

	document.querySelectorAll('#serial-options .input-group input,#serial-options .input-group select').forEach((item) => {
		item.addEventListener('change', async (e) => {
			if (!serialOpen) {
				return
			}
			//未找到API可以动态修改串口参数,先关闭再重新打开
			await closeSerial()
			//立即打开会提示串口已打开,延迟50ms再打开
			setTimeout(() => {
				openSerial()
			}, 50)
		})
	})

	//切换语言时更新未被用户修改过的默认内容
	document.addEventListener('langchange', () => {
		if (!localStorage.getItem('quickSendList')) {
			quickSendList = getDefaultQuickSendList()
			renderQuickGroups()
			quickSend.value = toolOptions.quickSendIndex
			quickSend.dispatchEvent(new Event('change'))
		}
		if (!worker && i18n.languages.some((language) => editor.getValue() === getDefaultCode(language))) {
			editor.setValue(getDefaultCode())
		}
	})

	//重制发送循环时钟
	function resetLoopSend() {
		clearInterval(serialloopSendTimer)
		if (toolOptions.loopSend) {
			serialloopSendTimer = setInterval(() => {
				send()
			}, toolOptions.loopSendTime)
		}
	}

	//清空
	document.getElementById('serial-clear').addEventListener('click', (e) => {
		serialLogs.innerHTML = ''
	})
	//复制
	document.getElementById('serial-copy').addEventListener('click', (e) => {
		let text = serialLogs.innerText
		if (text) {
			copyText(text)
		}
	})
	//保存
	document.getElementById('serial-save').addEventListener('click', (e) => {
		let text = serialLogs.innerText
		if (text) {
			saveText(text)
		}
	})
	//发送
	document.getElementById('serial-send').addEventListener('click', (e) => {
		send()
	})

	const serialToggle = document.getElementById('serial-open-or-close')
	const serialLogs = document.getElementById('serial-logs')
	updateLogStyle()

	//Ctrl+Enter 发送
	document.getElementById('serial-send-content').addEventListener('keydown', function (e) {
		if (e.key == 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
			e.preventDefault()
			changeOption('sendContent', this.value)
			send()
		}
	})

	//选择串口
	async function selectPort() {
		// 客户端授权
		try {
			const port = await serial.requestPort()
			//重新选择当前已打开的串口,无需处理
			if (port === serialPort && serialOpen) {
				return false
			}
			closeSerial()
			serialPort = port
			serialStatuChange(true)
			return true
		} catch (e) {
			//用户取消选择时不提示
			if (e.name != 'NotFoundError') {
				showMsg(t('portPermissionError') + e.toString())
			}
			return false
		}
	}
	document.getElementById('serial-select-port').addEventListener('click', selectPort)

	//关闭串口
	async function closeSerial() {
		if (serialOpen) {
			serialOpen = false
			reader?.cancel()
			setText(serialToggle, 'openPort')
			serialToggle.classList.replace('btn-danger', 'btn-primary')
			serialStatuChange(true)
		}
	}

	//打开串口
	async function openSerial() {
		let SerialOptions = {
			baudRate: parseInt(get('serial-baud')),
			dataBits: parseInt(get('serial-data-bits')),
			stopBits: parseInt(get('serial-stop-bits')),
			parity: get('serial-parity'),
			bufferSize: parseInt(get('serial-buffer-size')),
			flowControl: get('serial-flow-control'),
		}
		// console.log('串口配置', JSON.stringify(SerialOptions))
		serialPort
			.open(SerialOptions)
			.then(() => {
				setText(serialToggle, 'closePort')
				serialToggle.classList.replace('btn-primary', 'btn-danger')
				setStatus('success', 'portOpened', ' · ' + SerialOptions.baudRate)
				serialOpen = true
				serialClose = false
				localStorage.setItem('serialOptions', JSON.stringify(SerialOptions))
				readTask = readData()
			})
			.catch((e) => {
				showMsg(t('openFailed') + e.toString())
			})
	}

	//打开或关闭串口
	serialToggle.addEventListener('click', async () => {
		if (!serialPort) {
			//未选择串口时,直接弹出选择并打开
			if (await selectPort()) {
				openSerial()
			}
			return
		}

		if (serialPort.writable && serialPort.readable) {
			closeSerial()
			serialClose = true
			return
		}

		openSerial()
	})

	//提供给自检功能使用
	window.serialApp = {
		supported: serialSupported,
		serial,
		get port() {
			return serialPort
		},
		//关闭终端正在使用的串口,并切换到指定串口
		async acquire(port) {
			selfTesting = true
			serialClose = true
			await closeSerial()
			await readTask?.catch(() => {})
			serialPort = port
		},
		release(connected) {
			selfTesting = false
			serialStatuChange(connected)
		},
	}

	//设置读取元素
	function get(id) {
		return document.getElementById(id).value
	}
	function set(id, value) {
		return (document.getElementById(id).value = value)
	}

	//修改参数并保存
	function changeOption(key, value) {
		toolOptions[key] = value
		localStorage.setItem('toolOptions', JSON.stringify(toolOptions))
	}

	//串口事件监听
	serial.addEventListener('connect', (e) => {
		//已有打开的串口时,忽略其他设备的插入
		if (serialOpen || selfTesting) {
			return
		}
		serialStatuChange(true)
		serialPort = e.target
		//未主动关闭连接的情况下,设备重插,自动重连
		if (!serialClose) {
			openSerial()
		}
	})
	serial.addEventListener('disconnect', (e) => {
		//拔掉的不是当前串口,不影响当前连接
		if (serialPort && e.target !== serialPort) {
			return
		}
		setTimeout(() => {
			closeSerial()
			serialStatuChange(false)
		}, 500)
	})
	function serialStatuChange(statu) {
		setStatus(statu ? 'info' : 'danger', statu ? 'connected' : 'disconnected')
	}
	function setStatus(type, key, suffix = '') {
		document.getElementById('serial-status').innerHTML = `<div class="alert alert-${type}" role="alert"><span data-i18n="${key}">${t(key)}</span>${suffix}</div>`
	}
	//串口数据收发
	async function send() {
		if (selfTesting) {
			return
		}
		let content = document.getElementById('serial-send-content').value
		if (!content) {
			addLogErr(t('emptyContent'))
			return
		}
		if (toolOptions.hexSend) {
			await sendHex(content)
		} else {
			await sendText(content)
		}
	}

	//发送HEX到串口
	async function sendHex(hex) {
		const value = hex.replace(/\s+/g, '')
		if (/^[0-9A-Fa-f]+$/.test(value) && value.length % 2 === 0) {
			let data = []
			for (let i = 0; i < value.length; i = i + 2) {
				data.push(parseInt(value.substring(i, i + 2), 16))
			}
			await writeData(Uint8Array.from(data))
		} else {
			addLogErr(t('hexError') + hex)
		}
	}

	//发送文本到串口
	async function sendText(text) {
		const encoder = new TextEncoder()
		writeData(encoder.encode(text))
	}

	//写串口数据
	async function writeData(data) {
		if (selfTesting) {
			return
		}
		if (!serialPort || !serialPort.writable) {
			addLogErr(t('openPortFirst'))
			return
		}
		const writer = serialPort.writable.getWriter()
		if (toolOptions.addCRLF) {
			data = new Uint8Array([...data, 0x0d, 0x0a])
		}
		await writer.write(data)
		writer.releaseLock()
		addLog(data, false)
	}

	//读串口数据
	async function readData() {
		//切换串口后 serialPort 会改变,需保证关闭的是原来的串口
		const port = serialPort
		while (serialOpen && port === serialPort && port.readable) {
			reader = port.readable.getReader()
			try {
				while (true) {
					const { value, done } = await reader.read()
					if (done) {
						break
					}
					dataReceived(value)
				}
			} catch (error) {
			} finally {
				reader.releaseLock()
			}
		}
		await port.close()
	}

	//串口分包合并
	function dataReceived(data) {
		serialData.push(...data)
		if (toolOptions.timeOut == 0) {
			if (worker) {
				worker.postMessage({ type: 'uart_receive', data: serialData })
			}
			addLog(serialData, true)
			serialData = []
			return
		}
		//清除之前的时钟
		clearTimeout(serialTimer)
		serialTimer = setTimeout(() => {
			if (worker) {
				worker.postMessage({ type: 'uart_receive', data: serialData })
			}
			//超时发出
			addLog(serialData, true)
			serialData = []
		}, toolOptions.timeOut)
	}
	var ansi_up = new AnsiUp()
	//添加日志
	function addLog(data, isReceive = true) {
		let classname = 'text-primary'
		let form = '→'
		if (isReceive) {
			classname = 'text-success'
			form = '←'
		}
		newmsg = ''
		if (toolOptions.logType.includes('hex')) {
			let dataHex = []
			for (const d of data) {
				//转16进制并补0
				dataHex.push(('0' + d.toString(16).toLocaleUpperCase()).slice(-2))
			}
			if (toolOptions.logType.includes('&')) {
				newmsg += 'HEX:'
			}
			newmsg += dataHex.join(' ') + '<br/>'
		}
		if (toolOptions.logType.includes('text')) {
			let dataText = textdecoder.decode(Uint8Array.from(data))
			if (toolOptions.logType.includes('&')) {
				newmsg += 'TEXT:'
			}
			//转义HTML标签,防止内容被当作标签渲染
			newmsg += HTMLEncode(dataText)
		}
		if (toolOptions.logType.includes('ansi')) {
			const dataText = textdecoder.decode(Uint8Array.from(data))
			const html = ansi_up.ansi_to_html(dataText)
			newmsg += html
		}
		let time = toolOptions.showTime ? formatDate(new Date()) + '&nbsp;' : ''
		const template = '<div><span class="' + classname + '">' + time + form + '</span><br>' + newmsg + '</div>'
		let tempNode = document.createElement('div')
		tempNode.innerHTML = template
		serialLogs.append(tempNode)
		if (toolOptions.autoScroll) {
			serialLogs.scrollTop = serialLogs.scrollHeight - serialLogs.clientHeight
		}
	}
	//HTML转义
	function HTMLEncode(html) {
		var temp = document.createElement('div')
		temp.textContent != null ? (temp.textContent = html) : (temp.innerText = html)
		var output = temp.innerHTML
		temp = null
		return output
	}
	//HTML反转义
	function HTMLDecode(text) {
		var temp = document.createElement('div')
		temp.innerHTML = text
		var output = temp.innerText || temp.textContent
		temp = null
		return output
	}
	//系统日志
	function addLogErr(msg) {
		let time = toolOptions.showTime ? formatDate(new Date()) + '&nbsp;' : ''
		const template = '<div><span class="text-danger">' + time + ' ' + t('systemMessage') + '</span><br>' + msg + '</div>'
		let tempNode = document.createElement('div')
		tempNode.innerHTML = template
		serialLogs.append(tempNode)
		if (toolOptions.autoScroll) {
			serialLogs.scrollTop = serialLogs.scrollHeight - serialLogs.clientHeight
		}
	}

	//复制文本
	function copyText(text) {
		let textarea = document.createElement('textarea')
		textarea.value = text
		textarea.readOnly = 'readonly'
		textarea.style.position = 'absolute'
		textarea.style.left = '-9999px'
		document.body.appendChild(textarea)
		textarea.select()
		textarea.setSelectionRange(0, textarea.value.length)
		document.execCommand('copy')
		document.body.removeChild(textarea)
		showToast(t('copied'))
	}

	//保存文本
	function saveText(text) {
		let blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
		saveAs(blob, 'serial.log')
	}

	//下载文件
	function saveAs(blob, filename) {
		if (window.navigator.msSaveOrOpenBlob) {
			navigator.msSaveBlob(blob, filename)
		} else {
			let link = document.createElement('a')
			let body = document.querySelector('body	')
			link.href = window.URL.createObjectURL(blob)
			link.download = filename
			// fix Firefox
			link.style.display = 'none'
			body.appendChild(link)
			link.click()
			body.removeChild(link)
			window.URL.revokeObjectURL(link.href)
		}
	}

	//弹窗
	const modalTip = new bootstrap.Modal('#model-tip')
	function showMsg(msg, title = 'Web Serial') {
		//alert(msg)
		document.getElementById('modal-title').innerHTML = title
		document.getElementById('modal-message').innerHTML = msg
		modalTip.show()
	}

	//轻提示,自动消失
	const toast = new bootstrap.Toast('#toast')
	function showToast(msg) {
		document.querySelector('#toast .toast-body').textContent = msg
		toast.show()
	}

	//当前时间 精确到毫秒
	function formatDate(now) {
		const hour = now.getHours() < 10 ? '0' + now.getHours() : now.getHours()
		const minute = now.getMinutes() < 10 ? '0' + now.getMinutes() : now.getMinutes()
		const second = now.getSeconds() < 10 ? '0' + now.getSeconds() : now.getSeconds()
		const millisecond = ('00' + now.getMilliseconds()).slice(-3)
		return `${hour}:${minute}:${second}.${millisecond}`
	}

	//左右折叠
	document.querySelectorAll('.toggle-button').forEach((element) => {
		element.addEventListener('click', (e) => {
			e.currentTarget.parentElement.querySelector('.collapse').classList.toggle('show')
			e.currentTarget.querySelector('i').classList.toggle('bi-chevron-compact-right')
			e.currentTarget.querySelector('i').classList.toggle('bi-chevron-compact-left')
		})
	})

	//窄屏默认折叠边栏,给日志留出空间
	if (window.innerWidth < 1200) {
		document.querySelector('#serial-tools .toggle-button').click()
	}

	//设置名称
	const modalNewName = new bootstrap.Modal('#model-change-name')
	function changeName(callback, oldName = '') {
		set('model-new-name', oldName)
		modalNewName.show()
		document.getElementById('model-save-name').onclick = null
		document.getElementById('model-save-name').onclick = function () {
			callback(get('model-new-name'))
			modalNewName.hide()
		}
	}
})()
