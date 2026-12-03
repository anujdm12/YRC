import os
import tempfile
import unittest
import uuid

DB_FILE = tempfile.NamedTemporaryFile(suffix='.db', delete=False).name
os.environ['DATABASE_PATH'] = DB_FILE
os.environ['DATABASE_URL'] = ''
os.environ['SECRET_KEY'] = 'qr-attendance-test-secret'
import app as portal


class QRAttendanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.suffix = uuid.uuid4().hex[:12].upper()
        cls.token = f'qr-session-{cls.suffix}'
        with portal.app.app_context():
            conn = portal.db()
            admin = conn.execute(
                'INSERT INTO admins(username,password_hash,session_token) VALUES(?,?,?)',
                (f'qr-test-{cls.suffix}', 'not-used-by-this-test', cls.token))
            cls.admin_id = admin.lastrowid
            conn.execute("INSERT INTO admin_roles(admin_id,role,department) VALUES(?,'super_admin','')",
                         (cls.admin_id,))
            student = conn.execute(
                "INSERT INTO students(register_no,name,department,class_name,year,yrc_status) VALUES(?,?,?,'BCA',1,'Active')",
                (f'26BCA{cls.suffix}', 'QR Test Student', 'QR Test Department'))
            cls.student_id = student.lastrowid
            event = conn.execute(
                "INSERT INTO events(name,event_date,status) VALUES(?,'2026-12-02','Open')",
                (f'QR Test Event {cls.suffix}',))
            cls.event_id = event.lastrowid
            conn.commit()

    @classmethod
    def tearDownClass(cls):
        with portal.app.app_context():
            conn = portal.db()
            conn.execute('DELETE FROM attendance_sessions WHERE event_id=?', (cls.event_id,))
            conn.execute('DELETE FROM attendance WHERE event_id=?', (cls.event_id,))
            conn.execute('DELETE FROM event_participants WHERE event_id=?', (cls.event_id,))
            conn.execute('DELETE FROM events WHERE id=?', (cls.event_id,))
            conn.execute('DELETE FROM students WHERE id=?', (cls.student_id,))
            conn.execute('DELETE FROM admin_audit_logs WHERE admin_id=?', (cls.admin_id,))
            conn.execute('DELETE FROM admin_roles WHERE admin_id=?', (cls.admin_id,))
            conn.execute('DELETE FROM admins WHERE id=?', (cls.admin_id,))
            conn.commit()
    def authenticated_client(self):
        client = portal.app.test_client()
        with client.session_transaction() as web_session:
            web_session['admin_id'] = self.admin_id
            web_session['admin_session_token'] = self.token
            web_session['username'] = f'qr-test-{self.suffix}'
            web_session['admin_role'] = 'super_admin'
            web_session['_csrf_token'] = 'qr-csrf-token'
        return client

    def test_multi_device_scan_is_saved_once_and_closed_session_rejects_scans(self):
        path = f'/events/{self.event_id}/attendance/qr'
        admin_client = self.authenticated_client()
        self.assertEqual(200, admin_client.get(path).status_code)
        started = admin_client.post(path + '/start', data={'_csrf_token': 'qr-csrf-token'})
        self.assertEqual(302, started.status_code)

        first_device = self.authenticated_client()
        second_device = self.authenticated_client()
        for client, device_key, label in (
                (first_device, 'a' * 32, 'Chrome on Android'),
                (second_device, 'b' * 32, 'Safari on iPhone')):
            presence = client.post(path + '/presence', data={
                '_csrf_token': 'qr-csrf-token', 'device_key': device_key, 'device_label': label})
            self.assertEqual('ACTIVE', presence.get_json()['status'])

        unknown = first_device.post(path + '/scan', data={
            '_csrf_token': 'qr-csrf-token', 'device_key': 'a' * 32, 'register_no': 'UNKNOWN-QR-000'})
        self.assertEqual('NOT_FOUND', unknown.get_json()['status'])
        scan_data = {'_csrf_token': 'qr-csrf-token', 'device_key': 'a' * 32,
                     'register_no': f'26BCA{self.suffix}'}
        first_scan = first_device.post(path + '/scan', data=scan_data)
        self.assertEqual(201, first_scan.status_code)
        self.assertEqual('SUCCESS', first_scan.get_json()['status'])
        with portal.app.app_context():
            participant = portal.db().execute(
                'SELECT selection_status FROM event_participants WHERE event_id=? AND student_id=?',
                (self.event_id, self.student_id)).fetchone()
            attendance = portal.db().execute(
                'SELECT status FROM attendance WHERE event_id=? AND student_id=?',
                (self.event_id, self.student_id)).fetchone()
            self.assertEqual('Selected', participant['selection_status'])
            self.assertEqual('Present', attendance['status'])
        duplicate = second_device.post(path + '/scan', data={**scan_data, 'device_key': 'b' * 32})
        self.assertEqual('DUPLICATE', duplicate.get_json()['status'])

        live = first_device.get(path + '/status').get_json()
        self.assertEqual(1, live['registered'])
        self.assertEqual(1, live['present'])
        self.assertEqual(1, len(live['recent']))
        self.assertGreaterEqual(len(live['devices']), 2)

        stopped = admin_client.post(path + '/stop', data={'_csrf_token': 'qr-csrf-token'})
        self.assertEqual(302, stopped.status_code)
        after_close = first_device.post(path + '/scan', data=scan_data)
        self.assertEqual('CLOSED', after_close.get_json()['status'])


if __name__ == '__main__':
    unittest.main()
