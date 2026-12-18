import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: '인쇄소용 PDF 준비: Ghostscript 설치' };

// 인쇄소용 PDF(CMYK 변환)를 만들 PC에 Ghostscript를 까는 안내. 정적 화면(로그인 없이 열림).
const step = { margin: '.4em 0' } as const;

export default function Page() {
  return (
    <main>
      <section className="card">
        <h1>인쇄소용 PDF 준비: Ghostscript 설치</h1>
        <p className="muted" style={{ margin: 0 }}>
          조판 화면의 인쇄용 PDF는 화면용 색(RGB)입니다. 인쇄소에 넘기려면 인쇄용 색(CMYK)으로 바꿔야 하고, 이 변환에 무료 프로그램 <b>Ghostscript</b>가 필요합니다.
          인쇄소용 PDF를 만들 컴퓨터에 <b>한 번만</b> 설치하면 됩니다. 설치에는 <b>관리자 권한</b>이 필요합니다.
        </p>
      </section>

      <section className="card">
        <h2>방법 1. 공식 설치 파일로 설치 (추천)</h2>
        <ol>
          <li style={step}>웹 브라우저에서 <b>ghostscript.com/releases/gsdnld.html</b> 을 엽니다(Ghostscript 공식 사이트).</li>
          <li style={step}>표에서 <b>Ghostscript AGPL Release</b> 줄의 <b>Windows (64 bit)</b> 링크를 눌러 설치 파일(예: <code>gs10xxxw64.exe</code>)을 내려받습니다.</li>
          <li style={step}>내려받은 파일을 두 번 누릅니다. &lsquo;이 앱이 디바이스를 변경하도록 허용하시겠어요?&rsquo; 창이 뜨면 <b>예</b>를 누릅니다(관리자 확인).</li>
          <li style={step}>설치 창에서 <b>Next → I Agree → Next</b>(설치 위치는 기본값 <code>C:\Program Files\gs\…</code> 그대로) <b>→ Install</b>을 누릅니다.</li>
          <li style={step}>마지막 화면에서 체크 표시는 모두 끄고 <b>Finish</b>를 누릅니다.</li>
        </ol>
        <p className="note" style={{ margin: 0 }}>회사 PC라 &lsquo;예&rsquo; 버튼 대신 관리자 비밀번호를 묻는다면, 전산 담당자에게 이 화면을 보여 주고 설치를 부탁하세요.</p>
      </section>

      <section className="card">
        <h2>방법 2. 명령어로 설치 (Chocolatey가 있는 PC)</h2>
        <ol>
          <li style={step}>키보드의 <b>Windows 키</b>를 누르고 <b>PowerShell</b>을 입력합니다.</li>
          <li style={step}>검색 결과의 &lsquo;Windows PowerShell&rsquo;에서 <b>마우스 오른쪽 버튼 → 관리자 권한으로 실행</b>을 누르고, 확인 창에서 <b>예</b>를 누릅니다.</li>
          <li style={step}>열린 파란 창의 <b>제목줄이 &lsquo;관리자: Windows PowerShell&rsquo;</b>인지 확인합니다. &lsquo;관리자&rsquo;가 없으면 2번부터 다시 하세요. (제작 플랫폼 앱 안의 터미널은 관리자 권한이 아니라서 설치되지 않습니다.)</li>
          <li style={step}>아래 한 줄을 붙여 넣고 <b>Enter</b>를 누릅니다.
            <pre style={{ margin: '.4em 0' }}><code>choco install ghostscript -y</code></pre>
          </li>
          <li style={step}>몇 분 뒤 <code>Chocolatey installed 1/1 packages</code> 같은 문구가 나오면 끝입니다. 빨간 글자가 나오면 아래 &lsquo;문제가 생겼을 때&rsquo;를 보세요.</li>
        </ol>
      </section>

      <section className="card">
        <h2>설치 확인</h2>
        <ol>
          <li style={step}>PowerShell 창을 <b>새로</b> 엽니다(관리자 아니어도 됨). 설치 전에 열어 둔 창에서는 안 보일 수 있습니다.</li>
          <li style={step}><code>gswin64c -v</code> 를 입력하고 Enter를 누릅니다.</li>
          <li style={step}><code>GPL Ghostscript 10.xx …</code> 처럼 버전이 나오면 설치된 것입니다.</li>
        </ol>
      </section>

      <section className="card">
        <h2>문제가 생겼을 때</h2>
        <div className="tbl"><table><thead><tr><th>나온 메시지</th><th>원인</th><th>해결</th></tr></thead><tbody>
          <tr><td><code>Unable to obtain lock file access</code></td><td>관리자 권한이 아니거나, 이전 설치가 중간에 멈춰 잠금 파일이 남음</td><td>관리자 PowerShell로 다시 실행. 그래도 같으면 컴퓨터를 다시 켠 뒤 재시도, 또는 방법 1로 설치</td></tr>
          <tr><td><code>choco : 용어가 … 인식되지 않습니다</code></td><td>Chocolatey가 없는 PC</td><td>방법 1로 설치</td></tr>
          <tr><td><code>gswin64c : 용어가 … 인식되지 않습니다</code> (설치 확인 때)</td><td>창을 설치 전에 열었거나 설치가 끝나지 않음</td><td>PowerShell을 새로 열어 다시 확인. 그래도 안 되면 <code>C:\Program Files\gs</code> 폴더가 있는지 확인</td></tr>
          <tr><td>관리자 비밀번호를 물음</td><td>회사 PC 보안 정책</td><td>전산 담당자에게 설치 요청</td></tr>
        </tbody></table></div>
        <p className="note" style={{ margin: 0 }}>Ghostscript는 AGPL 라이선스 무료 프로그램입니다. 사내에서 PDF를 변환하는 데 쓰는 것은 문제없습니다.</p>
      </section>

      <p className="note"><Link href="/">← 대시보드로</Link></p>
    </main>
  );
}
