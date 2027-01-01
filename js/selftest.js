//适配器自检: TXD、RXD 由跳线帽短接时,发出的内容应原样返回
//本文件为 AFFIDARE 在 web-serial-debug 基础上新增
;(function () {
	const { t, setText } = i18n
	const app = window.serialApp
	const WCH_VENDOR_ID = 0x1a86
	const BAUD_RATES = [115200, 9600, 921600]
	const SEEN_KEY = 'selfTestSeen'
	const SUPPORT_EMAIL = 'affidaresupport@163.com'
	const $ = (id) => document.getElementById(id)
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

	const dialog = $('self-test')
	const modal = new bootstrap.Modal(dialog)
	const startButton = $('self-test-start')
	const otherPortButton = $('self-test-other')
	const progress = $('self-test-progress')
	const result = $('self-test-result')
	let running = false

	//结果: [标题, 说明...]
	const RESULTS = {
		pass: ['success', 'stPass', ['stPassNext', 'stPassScope']],
		none: ['danger', 'stNone', ['stNoneJumper', 'stNoneVoltage', 'stNonePort']],
		mismatch: ['warning', 'stMismatch', ['stMismatchHelp']],
		busy: ['warning', 'stBusy', ['stBusyHelp', 'stReplug']],
		unplugged: ['danger', 'stUnplugged', ['stUnpluggedHelp']],
		noPort: ['info', 'stNoPort', ['stNoPortCable', 'stNoPortAll', 'stNoPortDriver']],
		unsupported: ['warning', 'stUnsupported', ['stUnsupportedHelp']],
	}

	function showResult(name) {
		const [type, title, lines] = RESULTS[name]
		result.className = `alert alert-${type} mt-3 mb-0`
		result.innerHTML = ''
		const heading = document.createElement('div')
		heading.className = 'fs-5 fw-bold mb-1'
		setText(heading, title)
		const list = document.createElement('ul')
		list.className = 'mb-0 ps-3'
		lines.forEach((key) => setText(list.appendChild(document.createElement('li')), key))
		result.append(heading, list)
		if (name != 'pass' && name != 'unsupported') {
			result.append(supportLine(title))
		}
		$('self-test-wiring').classList.toggle('d-none', name != 'pass')
		result.scrollIntoView({ block: 'nearest' })
	}

	//客服邮箱,邮件中预填测试结果和浏览器信息,由用户确认后发送
	function supportLine(title) {
		const line = document.createElement('div')
		line.className = 'mt-2'
		const text = document.createElement('span')
		setText(text, 'stSupport')
		const link = document.createElement('a')
		link.className = 'alert-link'
		link.textContent = SUPPORT_EMAIL
		const steps = [...progress.children].map((row) => row.textContent.trim() + (row.querySelector('.bi-check-circle-fill') ? ' OK' : ' failed'))
		const body = ['', '', '---', t(title), ...steps, navigator.userAgent].join('\r\n')
		link.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('AFFIDARE adapter self-test: ' + t(title))}&body=${encodeURIComponent(body)}`
		line.append(text, ' ', link)
		return line
	}

	function addStep(baudRate) {
		const row = document.createElement('div')
		row.className = 'd-flex align-items-center py-1'
		row.innerHTML = `<span class="spinner-border spinner-border-sm text-secondary me-2"></span><span>${baudRate} baud</span>`
		progress.append(row)
		return (ok) => (row.firstChild.outerHTML = `<i class="bi ${ok ? 'bi-check-circle-fill text-success' : 'bi-x-circle-fill text-danger'} me-2"></i>`)
	}

	//以指定波特率收发一次,返回 pass / none / mismatch / unplugged
	async function loopback(port, baudRate) {
		await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none', bufferSize: 1024 })
		const decoder = new TextDecoder()
		const reader = port.readable.getReader()
		const writer = port.writable.getWriter()
		let received = ''
		let readError = null
		const pump = (async () => {
			while (true) {
				const { value, done } = await reader.read()
				if (done) {
					return
				}
				received += decoder.decode(value, { stream: true })
			}
		})().catch((e) => (readError = e))
		try {
			//丢弃打开时残留的数据,随机编号用来排除旧数据
			await sleep(100)
			received = ''
			const token = 'AFFIDARE-' + Math.random().toString(16).slice(2, 8).toUpperCase() + '-0123456789'
			writer.write(new TextEncoder().encode(token)).catch((e) => (readError = readError ?? e))
			const deadline = performance.now() + 1000
			while (performance.now() < deadline && !readError && !received.includes(token)) {
				await sleep(10)
			}
			if (received.includes(token)) {
				return 'pass'
			}
			if (readError?.name == 'NetworkError' || port.connected === false) {
				return 'unplugged'
			}
			return received || readError ? 'mismatch' : 'none'
		} finally {
			await reader.cancel().catch(() => {})
			await pump
			reader.releaseLock()
			writer.releaseLock()
			await port.close().catch(() => {})
		}
	}

	//优先使用已授权的适配器,否则弹出选择框
	async function choosePort(showAll) {
		const current = app.port
		if (!showAll && current && current.connected !== false && current.getInfo?.().usbVendorId == WCH_VENDOR_ID) {
			return current
		}
		return app.serial.requestPort(showAll ? {} : { filters: [{ usbVendorId: WCH_VENDOR_ID }] })
	}

	async function run(showAll) {
		if (running) {
			return
		}
		running = true
		startButton.disabled = otherPortButton.disabled = true
		progress.innerHTML = ''
		result.className = 'd-none'
		$('self-test-wiring').classList.add('d-none')
		let outcome = 'noPort'
		let connected = false
		let acquired = false
		try {
			const port = await choosePort(showAll)
			acquired = true
			await app.acquire(port)
			connected = true
			for (const baudRate of BAUD_RATES) {
				const finish = addStep(baudRate)
				try {
					outcome = await loopback(port, baudRate)
				} catch (e) {
					console.error(e)
					outcome = port.connected === false ? 'unplugged' : 'busy'
				}
				finish(outcome == 'pass')
				if (outcome != 'pass') {
					break
				}
			}
			connected = outcome != 'unplugged'
		} catch (e) {
			//未选择端口
			console.warn(e)
		} finally {
			if (acquired) {
				app.release(connected)
			}
			running = false
			startButton.disabled = otherPortButton.disabled = false
			setText(startButton, 'stAgain')
			otherPortButton.classList.toggle('d-none', outcome == 'pass')
			showResult(outcome)
		}
	}

	startButton.addEventListener('click', () => run(false))
	otherPortButton.addEventListener('click', () => run(true))
	$('self-test-open').addEventListener('click', () => modal.show())
	//测试进行中不允许关闭
	dialog.addEventListener('hide.bs.modal', (e) => {
		if (running) {
			e.preventDefault()
			return
		}
		localStorage.setItem(SEEN_KEY, '1')
		if (location.hash == '#test') {
			history.replaceState(null, '', location.pathname + location.search)
		}
	})
	window.addEventListener('hashchange', () => location.hash == '#test' && modal.show())

	if (!app.supported) {
		startButton.disabled = true
		showResult('unsupported')
	}
	//首次打开或通过 #test 链接进入时直接显示自检
	if (location.hash == '#test' || !localStorage.getItem(SEEN_KEY)) {
		modal.show()
	}
})()
